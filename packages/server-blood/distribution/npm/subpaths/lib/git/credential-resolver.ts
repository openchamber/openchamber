import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { join } from 'node:path';
import { snapshot, executeKeyFile, keyError } from '../../git-key-file.js';
import type { CredentialResolverOptions, CredentialResolveInput, SshInspectionOptions, SshSnapshotOptions } from './credential-contracts.js';
import type { ManagedSshCredentialRecord } from '../../../contracts/lib/git/ssh-credential-storage.js';
import { binding } from '../../native.js';
import { isPlainObject, hasExactKeys } from '../shared/guards.js';
import { credentialDependency, gitCredentialErrorFields, isGitString } from './input-guards.js';
import { isExtensionProviderId, isProviderId, isProviderUserId } from '../source-control/provider-id.js';
import type { ProviderDescriptor } from '../source-control/provider-contract.js';
import { isPrivateNetworkHost } from '../source-control/private-network-host.js';
import { descriptorAllowsLoopbackHttp, isLoopbackHost } from './loopback-http.js';

const portFor = binding<(protocol: string) => string>('git.defaultPort');
const validPath = binding<(path: string) => boolean>('git.validPath');
const invalid = (name: string) => new Error(`Invalid Git credential ${name}`);

function required(value: unknown, name: string) {
  if (!isGitString(value) || !value || value.trim() !== value || /[\0\r\n]/.test(value)) throw invalid(name);
  return value;
}

function encode(value: string, provider?: string, instance?: string) {
  if (provider && instance && isExtensionProviderId(provider)) {
    if (!isProviderUserId(provider, instance, value)) throw invalid('provider user');
  } else {
    required(value, 'reference value');
  }
  return Buffer.from(value, 'utf8').toString('base64url');
}

function decode(value?: string, provider?: string, instance?: string) {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) throw invalid('reference');
  const raw = Buffer.from(value, 'base64url').toString('utf8');
  if (!raw || encode(raw, provider, instance) !== value) throw invalid('reference');
  return raw;
}

export function createSshCredentialReference(keyId: string) {
  return `ocgit:v1:ssh:${encode(keyId)}`;
}
export function createHttpsCredentialReference({ provider, instance, credentialId, credentialRevision, providerUserId }: {
  provider: string; instance: string; credentialId: string; credentialRevision: number; providerUserId: string;
}) {
  if (!isProviderId(provider)) throw invalid('provider');
  if (!Number.isSafeInteger(credentialRevision) || credentialRevision < 1) throw invalid('revision');
  return ['ocgit:v2:https', provider, encode(instance), encode(credentialId), credentialRevision,
    encode(providerUserId, provider, instance)].join(':');
}
export function parseGitCredentialReference(reference: unknown) {
  const parts = required(reference, 'reference').split(':');
  const [prefix, version, mode, provider, site, id, revision, user] = parts;
  if (prefix !== 'ocgit') throw invalid('reference');
  if (parts.length === 4 && version === 'v1' && mode === 'ssh') {
    return Object.freeze({ version: 1, transport: 'ssh', keyId: decode(provider) });
  }
  const credentialRevision = Number(revision);
  if (parts.length !== 8 || version !== 'v2' || mode !== 'https' || !isProviderId(provider) ||
      !/^[1-9]\d*$/.test(revision ?? '') || !Number.isSafeInteger(credentialRevision)) throw invalid('reference');
  const instance = decode(site);
  return Object.freeze({ version: 2, transport: 'https', provider, instance, credentialId: decode(id),
    credentialRevision, providerUserId: decode(user, provider, instance) });
}

export function normalizeGitCredentialEndpoint(endpoint: unknown) {
  if (!isPlainObject(endpoint)) throw invalid('endpoint');
  const protocol = required(endpoint.protocol, 'endpoint protocol').replace(/:$/, '').toLowerCase();
  const fallback = portFor(protocol);
  if (!fallback) throw invalid('endpoint protocol');
  const host = URL.parse(`${protocol}://${required(endpoint.host, 'endpoint host')}`);
  if (!host || host.username || host.password || host.search || host.hash || (host.pathname && host.pathname !== '/')) {
    throw invalid('endpoint host');
  }
  const port = Number(endpoint.port == null || endpoint.port === '' ? host.port || fallback : endpoint.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw invalid('endpoint port');
  if (host.port && Number(host.port) !== port) throw new Error('Conflicting Git credential endpoint port');
  let path;
  try { path = decodeURIComponent(required(endpoint.path, 'endpoint path').replace(/^\/+|\/+$/g, '')); }
  catch { throw invalid('endpoint path'); }
  if (!validPath(path)) throw invalid('endpoint path');
  return Object.freeze({ protocol, host: host.hostname.toLowerCase(), port, path });
}

const endpointFromUrl = (url: URL) => normalizeGitCredentialEndpoint({
  protocol: url.protocol, host: url.hostname, port: url.port, path: url.pathname,
});
export function normalizeGitRemoteEndpoint(remote: unknown) {
  const value = required(remote, 'endpoint URL');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    const scp = /^(?:[^@/:\s]+@)?([^/:\s]+):(.+)$/.exec(value);
    if (!scp) throw invalid('endpoint URL');
    return normalizeGitCredentialEndpoint({ protocol: 'ssh', host: scp[1], path: scp[2] });
  }
  const url = URL.parse(value);
  if (!url) throw invalid('endpoint URL');
  if ((url.username && url.protocol !== 'ssh:') || url.password || url.search || url.hash) {
    throw new Error('Git endpoint credentials are not allowed');
  }
  return endpointFromUrl(url);
}

type Endpoint = ReturnType<typeof normalizeGitCredentialEndpoint>;
export function gitLfsCredentialEndpointAliases(endpoint: unknown, derivedFromRemote?: string) {
  const item = normalizeGitCredentialEndpoint(endpoint);
  const aliases: Endpoint[] = [];
  const suffix = '/info/lfs';
  if (item.path.endsWith(suffix) && item.path.length > suffix.length) {
    const path = item.path.slice(0, -suffix.length);
    aliases.push(Object.freeze({ ...item, path }));
    if (derivedFromRemote !== undefined && /^https:\/\//i.test(derivedFromRemote)) {
      const source = endpointFromUrl(new URL(derivedFromRemote));
      if (source.host === item.host && source.protocol === item.protocol && source.port === item.port &&
        `${source.path}.git` === path) aliases.push(source);
    }
  }
  return Object.freeze(aliases);
}

export function endpointIsInstanceOrigin(descriptor: ProviderDescriptor | null | undefined, origin: URL, endpoint: Endpoint) {
  const https = origin.protocol === 'https:' && endpoint.protocol === 'https';
  if (!https) {
    if (origin.protocol !== 'http:' || endpoint.protocol !== 'http') return false;
    if (!(isLoopbackHost(origin.hostname) && descriptorAllowsLoopbackHttp(descriptor))) {
      if (!descriptor || !isPrivateNetworkHost(origin.hostname)) return false;
      try { if (descriptor.instance.normalize(origin.origin) !== origin.origin) return false; }
      catch { return false; }
    }
  }
  return origin.hostname.toLowerCase() === endpoint.host && Number(origin.port || portFor(endpoint.protocol)) === endpoint.port;
}
export function allowsManagedHttpsInstance(descriptor: ProviderDescriptor, instance: string) {
  const rule = descriptor.transport.managedHttpsInstances;
  return rule === 'any' || rule(instance);
}
export { fileIdentity, removeOwnedFile } from '../../git-key-file.js';
export const snapshotSshPrivateKey = (options: SshSnapshotOptions) => snapshot(options, required);
export type SshKeySnapshot = Awaited<ReturnType<typeof snapshotSshPrivateKey>>;
const fingerprint = binding<(output: string) => string>('git.sshFingerprint');
const reasonFor = binding<(code: string) => string>('git.sshInspection');
const anonymous = binding<(input: CredentialResolveInput) => boolean>('git.anonymousKeys');
type Resolver = ReturnType<typeof import('../../../contracts/lib/git/credential-resolver.js').createGitCredentialResolver>;
const accountResult = binding<(ref: ReturnType<typeof parseGitCredentialReference>, account: unknown,
  policy: ProviderDescriptor['transport']['httpsUsername'], endpoint: Endpoint) =>
    Extract<Awaited<ReturnType<Resolver['resolve']>>, { transport: 'https' }>>('git.accountResult');

async function verify(record: ManagedSshCredentialRecord | null, id: string, options: Omit<SshSnapshotOptions, 'privateKeyPath'>,
  store: CredentialResolverOptions['passphrases']) {
  const keys = ['id', 'privateKeyPath', 'fingerprint'];
  if (record && Object.hasOwn(record, 'passphraseCredentialId')) keys.push('passphraseCredentialId');
  if (!isPlainObject(record) || !hasExactKeys(record, keys) || record.id !== id) {
    throw new Error('Managed SSH key is unavailable');
  }
  const expected = required(record.fingerprint, 'SSH fingerprint');
  if (fingerprint(expected) !== expected) throw new Error('Managed SSH key fingerprint is invalid');
  const passphrase = record.passphraseCredentialId
    ? await credentialDependency(store, 'read').read(record.passphraseCredentialId) : '';
  if (passphrase === null) throw keyError('SSH_KEY_UNVERIFIABLE', 'Saved SSH passphrase is unavailable');
  const key = await snapshotSshPrivateKey({ ...options, privateKeyPath: record.privateKeyPath, passphrase });
  if (key.fingerprint === expected) return key;
  if (!await key.cleanup()) throw new Error('Managed SSH key cleanup failed');
  throw keyError('SSH_KEY_FINGERPRINT_MISMATCH', 'Managed SSH key fingerprint does not match');
}

export async function inspectManagedSshCredential(record: ManagedSshCredentialRecord, {
  fsImpl = fs, executeFile, snapshotRoot, deadline = Date.now() + 10000, passphrases,
}: SshInspectionOptions = {}) {
  let key;
  try {
    key = await verify(record, record.id, { fsImpl, realpath: fsImpl.realpath, execute: executeFile, snapshotRoot,
      deadline, operationId: `inventory_${randomUUID()}` }, passphrases);
  } catch (error) {
    const reason = reasonFor(String(gitCredentialErrorFields(error)?.code));
    if (reason) return { status: 'unavailable', reason };
    throw new Error('Managed SSH credential inspection failed');
  }
  if (!await key.cleanup()) throw new Error('Managed SSH credential inspection cleanup failed');
  return { status: 'ready' };
}

export function createGitCredentialResolver({ readTransportCredential, describeProvider, lookupManagedSshKey, passphrases,
  fsImpl = fs, realpath = fs.realpath, executeFile = executeKeyFile, snapshotRoot = join(os.tmpdir(), 'openchamber-git-ssh'),
}: CredentialResolverOptions = {}): Resolver {
  const resolve: Resolver['resolve'] = async input => {
    const { mode, credentialId, endpoint: raw, operationId, deadline, controls } = input;
    if (mode === 'system') return Object.freeze({ mode });
    if (mode === 'anonymous') {
      if (!anonymous(input) || normalizeGitCredentialEndpoint(raw).protocol !== 'https') {
        throw new Error('Anonymous Git transport requires credential-free HTTPS');
      }
      return Object.freeze({ mode });
    }
    if (mode !== 'managed') throw invalid('mode');
    const reference = parseGitCredentialReference(credentialId);
    const allowedEndpoint = normalizeGitCredentialEndpoint(raw);
    if (reference.transport === 'ssh') {
      if (allowedEndpoint.protocol !== 'ssh') throw new Error('Managed SSH credential requires SSH');
      if (!(lookupManagedSshKey instanceof Function)) throw new Error('Managed SSH credentials are unavailable');
      const key = await verify(await lookupManagedSshKey(reference.keyId), reference.keyId, {
        fsImpl, realpath, execute: executeFile, operationId, snapshotRoot, deadline, controls,
      }, passphrases);
      return Object.freeze({ mode, transport: 'ssh', key, allowedEndpoint });
    }
    const { provider, instance, credentialRevision } = reference;
    const descriptor = describeProvider instanceof Function && describeProvider(provider);
    if (!descriptor) throw new Error('Managed provider account is unavailable');
    if (!['https', 'http'].includes(allowedEndpoint.protocol)) throw new Error('Managed HTTPS credentials require HTTPS');
    if (!allowsManagedHttpsInstance(descriptor, instance)) throw new Error('Invalid managed provider instance');
    let origin;
    try { origin = descriptor.instance.origin(instance); } catch { throw new Error('Invalid managed provider instance'); }
    if (!endpointIsInstanceOrigin(descriptor, origin, allowedEndpoint)) {
      throw new Error('Git endpoint is outside the managed credential policy');
    }
    if (!(readTransportCredential instanceof Function)) throw new Error('Managed HTTPS credentials are unavailable');
    const account = await readTransportCredential({ provider, instance, credentialId: reference.credentialId, credentialRevision });
    return accountResult(reference, account, descriptor.transport.httpsUsername, allowedEndpoint);
  };
  return Object.freeze({ resolve });
}
