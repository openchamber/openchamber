import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { error, exact, invalid, pack, required, text, transport, unsupported, type Providers } from './git-plan-input.js';
import { isString } from './lib/shared/guards.js';
import type { JsonObject, JsonValue } from './lib/shared/json-values.js';
import { normalizeSourceControlProviderInstance } from './lib/source-control/provider-instance.js';
import { fingerprintRemoteUrl, redactRemoteUrl } from './lib/source-control/url-redaction.js';
import { createHttpsCredentialReference, endpointIsInstanceOrigin, normalizeGitRemoteEndpoint } from './lib/git/credential-resolver.js';
import { withDerivedFromRemote } from './lib/git/hydration-results.js';
import { isSafeTransferEndpoint } from './lib/git/transfer-endpoint.js';
import type { AuxiliaryGrant, CloneInternal, HydrationInspection, HydrationRequirement, HydrationTransfer, NetworkRuntimeIdentity,
  PlannerOptions } from './lib/git/network-plan-contracts.js';

function endpoint(value: JsonValue | undefined, display: boolean) {
  if (!exact(value, ['displayUrl', 'fingerprint'])) throw error('auxiliary endpoint is invalid');
  if (display) {
    const url = required(value.displayUrl, 'Git endpoint');
    if (!isSafeTransferEndpoint(url) || (url.includes('://') && new URL(url).username)) throw error('Git endpoint is invalid');
  }
  return { displayUrl: required(value.displayUrl, 'auxiliary endpoint displayUrl'),
    fingerprint: text(value.fingerprint, 'auxiliary endpoint fingerprint', 'fingerprint') };
}
const kind = (value: JsonValue | undefined) => value === 'submodule' || value === 'lfs';
function unique(items: AuxiliaryGrant[] | HydrationRequirement[], name: string) {
  const keys = items.map(item => `${item.kind}\0${'path' in item ? item.path : ''}\0${item.endpoint.fingerprint}`);
  if (keys.length !== new Set(keys).size) throw error(`${name} must be unique`);
}
export function hydrationParts(input: HydrationInspection) {
  if (!Array.isArray(input.requirements) || input.requirements.length > 256) throw error('checkout hydration requirements are invalid');
  const requirements = input.requirements.map(item => {
    if (!exact(item, ['kind', 'path', 'endpoint']) || !kind(item.kind) || !exact(item.endpoint, ['displayUrl', 'fingerprint'])) {
      throw error('checkout hydration requirement is invalid');
    }
    const display = endpoint(item.endpoint, true);
    return { kind: item.kind, path: text(item.path, 'checkout path', 'path'), endpoint: display };
  });
  unique(requirements, 'checkout hydration requirements');
  if (!Array.isArray(input.transfers) || input.transfers.length > 256) throw error('checkout hydration transfers are invalid');
  const transfers: HydrationTransfer[] = input.transfers.map(item => {
    if (!exact(item, ['kind', 'path', 'endpoint', 'rawEndpoint'], ['derivedFromRemote']) || !kind(item.kind) ||
      !exact(item.endpoint, ['displayUrl', 'fingerprint']) || item.derivedFromRemote !== undefined && !isString(item.derivedFromRemote)) {
      throw error('checkout hydration transfer is invalid');
    }
    const rawEndpoint = required(item.rawEndpoint, 'auxiliary raw endpoint');
    if (!isSafeTransferEndpoint(rawEndpoint)) throw error('Git endpoint is invalid');
    const transfer = { kind: item.kind, path: text(item.path, 'checkout path', 'path'), endpoint: endpoint(item.endpoint, false), rawEndpoint };
    if (redactRemoteUrl(rawEndpoint) !== transfer.endpoint.displayUrl || fingerprintRemoteUrl(rawEndpoint) !== transfer.endpoint.fingerprint) {
      throw error('checkout hydration transfer endpoint is invalid');
    }
    return withDerivedFromRemote(transfer, item.derivedFromRemote);
  });
  const approved = new Set(requirements.map(item => JSON.stringify(item)));
  if (transfers.some(({ kind, path, endpoint }) => !approved.has(JSON.stringify({ kind, path, endpoint })))) {
    throw error('checkout hydration transfers do not match requirements');
  }
  unique(transfers, 'checkout hydration transfers');
  return { requirements, transfers };
}
function grantsFor(input: JsonValue | undefined) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 256) throw error('auxiliaryGrants is invalid');
  const grants = input.map(item => {
    if (!exact(item, ['kind', 'endpoint', 'transportMode'], ['credentialId', 'unverifiedConfirmed']) || !kind(item.kind) ||
      !exact(item.endpoint, ['displayUrl', 'fingerprint'])) throw error('auxiliary grant is invalid');
    const { mode } = transport(item.transportMode);
    const grant: AuxiliaryGrant = { kind: item.kind, endpoint: endpoint(item.endpoint, true), transportMode: mode };
    if (mode === 'managed') grant.credentialId = required(item.credentialId, 'auxiliary credentialId');
    else if (Object.hasOwn(item, 'credentialId')) throw error('credentialId is not allowed for credential-free auxiliary grant');
    if (mode === 'system') {
      if (item.unverifiedConfirmed !== true) throw error('Explicit confirmation of unverified System Git is required for every auxiliary grant');
      grant.unverifiedConfirmed = true;
    } else if (Object.hasOwn(item, 'unverifiedConfirmed')) throw error('System confirmation is not allowed for this auxiliary grant');
    if (mode === 'anonymous' && normalizeGitRemoteEndpoint(grant.endpoint.displayUrl).protocol !== 'https') throw unsupported('Anonymous Git transport requires HTTPS');
    return grant;
  });
  unique(grants, 'auxiliary grants');
  return grants;
}
export async function clonePlan(input: JsonObject, options: PlannerOptions, providers: Providers, origins: () => Promise<readonly string[]>,
  runtimeIdentity: NetworkRuntimeIdentity, createId: () => string) {
  const { fsImpl: io = fs, pathImpl: paths = path, resolveSourceControlAccount: resolve, validateManagedSshCredential: validate } = options;
  if (!exact(input, ['operation', 'remoteUrl', 'destinationPath', 'transportMode'],
    ['credentialAccount', 'providerAccount', 'sshCredentialId', 'unverifiedConfirmed', 'gitIdentityId', 'auxiliaryGrants'])) throw error('Git clone input is invalid');
  const decoration = transport(input.transportMode);
  const transportMode = decoration.mode;
  const confirmedHttp = await origins();
  const url = required(input.remoteUrl, 'remoteUrl');
  if (!isSafeTransferEndpoint(url, providers, { httpsName: transportMode === 'system', confirmedHttp })) throw error('remoteUrl is invalid');
  const hosts = new Set<string>();
  const note = (provider: string, instance: string) => {
    const descriptor = providers.get(provider);
    if (descriptor?.transport.appendDotGitToHttpsClone) hosts.add(descriptor.instance.origin(instance).host);
  };
  for (const provider of providers.list()) for (const instance of provider.instance.defaultInstances) note(provider.id, instance);
  const accountFor = (value: JsonValue | undefined, parsed: ReturnType<typeof normalizeGitRemoteEndpoint>, managed: boolean) => {
    const label = managed ? 'Credential' : 'Provider';
    if (!exact(value, ['provider', 'instance', 'accountId']) || !isString(value.provider) || !providers.has(value.provider)) {
      throw error(managed ? 'An explicit credential account is required' : 'Provider account is invalid');
    }
    const provider = value.provider;
    let instance: string;
    try { instance = normalizeSourceControlProviderInstance(provider, isString(value.instance) ? value.instance : '', providers); }
    catch { throw error(`${label} account instance is invalid`); }
    const descriptor = providers.get(provider);
    if (!descriptor) throw new TypeError('Registered provider descriptor is missing');
    const origin = descriptor.instance.origin(instance);
    if (managed ? !endpointIsInstanceOrigin(descriptor, origin, parsed) : origin.hostname !== parsed.host) {
      throw error(managed ? 'Credential account does not match the HTTPS endpoint' : 'Provider account does not match the clone endpoint');
    }
    note(provider, instance);
    const accountId = required(value.accountId, `${label.toLowerCase()} accountId`);
    if (value.accountId !== accountId) throw error(`${label} account is invalid`);
    return { provider, instance, accountId };
  };
  let credentialId: string | undefined;
  if (transportMode === 'system') {
    if (input.unverifiedConfirmed !== true || input.credentialAccount !== undefined || Object.hasOwn(input, 'sshCredentialId')) {
      throw error('Explicit confirmation of unverified System Git is required');
    }
  } else if (transportMode === 'anonymous') {
    if (['credentialAccount', 'sshCredentialId', 'unverifiedConfirmed'].some(key => Object.hasOwn(input, key))) {
      throw error('Anonymous transport does not accept credentials or System confirmation');
    }
    if (normalizeGitRemoteEndpoint(url).protocol !== 'https') throw unsupported('Anonymous Git transport requires HTTPS');
  } else {
    if (input.unverifiedConfirmed !== undefined) throw error('System confirmation is not allowed for managed transport');
    const parsed = normalizeGitRemoteEndpoint(url);
    if (parsed.protocol === 'ssh') {
      if (Object.hasOwn(input, 'credentialAccount')) throw error('Managed SSH clone requires a host credential reference, not a provider account');
      credentialId = required(input.sshCredentialId, 'SSH credential reference');
      if (!validate) throw unsupported('Managed SSH inventory is unavailable');
      try { await validate(credentialId); }
      catch { throw invalid('Selected managed SSH credential is unavailable'); }
    } else {
      if (Object.hasOwn(input, 'sshCredentialId')) throw error('Managed SSH credentials require SSH');
      const { provider, instance, accountId } = accountFor(input.credentialAccount, parsed, true);
      if (!resolve) throw unsupported('Managed HTTPS credential inventory is unavailable');
      const account = await resolve({ provider, instance, accountId });
      if (account?.credentialId !== accountId || account.status !== 'valid' || !account.credentialRevision || !Number.isSafeInteger(account.credentialRevision) ||
        account.credentialRevision < 1 || !isString(account.providerUserId) || !account.providerUserId.startsWith(`${instance}#`) ||
        !isString(account.secret) || !account.secret || /[\r\n\0]/.test(account.secret)) throw invalid('Selected managed HTTPS credential is unavailable');
      credentialId = createHttpsCredentialReference({ provider, instance, credentialId: accountId,
        credentialRevision: account.credentialRevision, providerUserId: account.providerUserId });
    }
  }
  const operationId = createId();
  const destination = paths.resolve(required(input.destinationPath, 'destinationPath'));
  const displayName = paths.basename(destination);
  const temporaryDirectory = paths.join(paths.dirname(destination), `.${displayName}.openchamber-${operationId}.tmp`);
  const exists = (file: string) => io.stat(file).then(() => true, reason => {
    if (reason?.code !== 'ENOENT') throw reason;
    return false;
  });
  if (await exists(destination)) throw error('Clone destination already exists');
  if (await exists(temporaryDirectory)) throw error('Clone temporary directory already exists');
  const parsed = normalizeGitRemoteEndpoint(redactRemoteUrl(url));
  const providerAccount = input.providerAccount === undefined ? undefined : accountFor(input.providerAccount, parsed, false);
  const https = url.startsWith('https://') ? new URL(url) : null;
  const raw = https && hosts.has(https.host) && !/\.git$/i.test(https.pathname) ? `${url}.git` : url;
  const internal: CloneInternal = { destination, temporaryDirectory, transportMode, auxiliaryGrants: grantsFor(input.auxiliaryGrants) };
  if (providerAccount) internal.providerAccount = providerAccount;
  if (transportMode === 'system') internal.unverifiedConfirmed = true;
  if (credentialId) internal.credentialId = credentialId;
  if (input.gitIdentityId !== undefined) internal.gitIdentityId = required(input.gitIdentityId, 'gitIdentityId');
  const target = { operation: 'clone', remote: { displayUrl: redactRemoteUrl(raw), fingerprint: fingerprintRemoteUrl(raw) },
    destination: { displayName, fingerprint: createHash('sha256').update(destination).digest('base64url') } };
  return pack({ operationId, runtimeIdentity, transport: decoration, target }, internal, raw);
}
