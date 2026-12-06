import { isPlainObject } from '../shared/guards.js';
import { isGitArray as isArray, isGitString as isString } from './input-guards.js';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fingerprintRemoteUrl, redactRemoteUrl } from '../source-control/url-redaction.js';
import { normalizeSourceControlProviderInstance } from '../source-control/provider-instance.js';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import { createHttpsCredentialReference, endpointIsInstanceOrigin, normalizeGitRemoteEndpoint } from './credential-resolver.js';
import { loopbackHttpPermitted } from './loopback-http.js';
import { inspectForHydrationPlan, withDerivedFromRemote } from './hydration-results.js';
import type { CheckoutHydrationFailure } from './network-execution-contracts.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import type {
  AuxiliaryGrant, CloneInternal, ContributorSelection, ExistingInternal,
  ExistingTarget, ForceWithLease, HydrationRequirement, HydrationTransfer, NetworkRemote,
  NetworkRuntimeIdentity, PlannerOptions, ReviewPush, TransportAuthority, TransportMode,
  UncheckedNetworkInput,
  FrozenPlanJson, SyncInputTarget, SyncInternalTarget,
} from './network-plan-contracts.js';

const isSafeInteger = (value: unknown): value is number => Number.isSafeInteger(value);
const isInteger = (value: unknown): value is number => Number.isInteger(value);
const isAuxiliaryKind = (value: unknown): value is 'submodule' | 'lfs' => ['submodule', 'lfs'].some((kind) => kind === value);
const capture = (match: RegExpMatchArray, index: number) => {
  const value = match[index];
  if (value === undefined) throw new TypeError('Matched Git endpoint capture is missing');
  return value;
};
const hasSystemTransport = (value: unknown): value is { transportMode: 'system' } => value !== null
  && (typeof value === 'object' || typeof value === 'function') && 'transportMode' in value && value.transportMode === 'system';
const occupied = <Value>(value: Value | undefined): Value => {
  if (value === undefined) throw new TypeError('Validated Git plan value is missing');
  return value;
};
const hasMissingFileCode = (value: unknown): value is { code: 'ENOENT' } => value !== null
  && (typeof value === 'object' || typeof value === 'function') && 'code' in value && value.code === 'ENOENT';
const OPERATIONS = ['push', 'fetch', 'pull', 'delete-remote-branch', 'sync', 'clone', 'checkout-hydration'];
const isNetworkInput = (value: unknown): value is UncheckedNetworkInput & { operation: string } => {
  if (!isPlainObject(value)) return false;
  const operation = value.operation;
  return OPERATIONS.some((candidate) => candidate === operation);
};
const SHA_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i;
const REF_COMPONENT_PATTERN = /^(?!\.)(?!.*(?:\.\.|\/\.|\.lock(?:\/|$)))(?!.*[~^:?*[\\\s])(?!.*\/$)(?!.*\/\/)[^\0-\x20\x7f]+$/;
const isBoolean = (value: unknown): value is boolean => Object.prototype.toString.call(value) === '[object Boolean]'
  && (value === true || value === false);
const hasExactKeys = (value: JsonObject, required: string[], optional: string[] = []) => {
  const keys = Object.keys(value);
  return required.every((key) => keys.includes(key))
    && keys.every((key) => required.includes(key) || optional.includes(key));
};
function cloneAndFreeze<Value extends JsonValue | undefined>(value: Value): Value;
function cloneAndFreeze(value: JsonValue | undefined): FrozenPlanJson | undefined {
  if (Array.isArray(value)) return Object.freeze(value.map(cloneAndFreeze));
  if (!isPlainObject(value)) return value;
  return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, cloneAndFreeze(child)]),
  ));
}

const planError = (message: string, status = 400, code = 'INVALID_GIT_NETWORK_OPERATION') => {
  return Object.assign(new Error(message), { code, status });
};
const requiredString = (value: JsonValue | undefined, name: string) => {
  if (!isString(value) || !value.trim()) throw planError(`${name} is required`);
  const result = value.trim();
  if (result.startsWith('-') || /[\0\r\n]/.test(result)) throw planError(`${name} is invalid`);
  return result;
};
const parseDigest = (value: JsonValue | undefined, name: string) => {
  if (!isString(value) || !value.trim()) throw planError(`${name} is required`);
  const result = value.trim();
  if (/[\0\r\n]/.test(result)) throw planError(`${name} is invalid`);
  return result;
};
const parseSha = (value: JsonValue | undefined, name: string) => {
  const sha = requiredString(value, name);
  if (!SHA_PATTERN.test(sha)) throw planError(`${name} is invalid`);
  return sha.toLowerCase();
};
const parseFingerprint = (value: JsonValue | undefined, name: string) => {
  const fingerprint = parseDigest(value, name);
  if (!/^[A-Za-z0-9_-]{43}$/.test(fingerprint)) throw planError(`${name} is invalid`);
  return fingerprint;
};
const parseRemote = (value: JsonValue | undefined) => {
  if (!isPlainObject(value)
    || !hasExactKeys(value, ['name', 'endpoint'])
    || !isPlainObject(value.endpoint)
    || !hasExactKeys(value.endpoint, ['displayUrl', 'fingerprint'])) {
    throw planError('remote is invalid');
  }
  return {
    name: requiredString(value.name, 'remote name'),
    endpoint: {
      displayUrl: requiredString(value.endpoint.displayUrl, 'remote displayUrl'),
      fingerprint: parseDigest(value.endpoint.fingerprint, 'remote fingerprint'),
    },
  };
};
const parseCheckoutPath = (value: JsonValue | undefined, name = 'checkout path') => {
  const result = requiredString(value, name);
  if (result !== value || result.length > 4096 || /[^\u0020-\u007e\u0080-\uffff]/.test(result)
    || path.isAbsolute(result) || /^[A-Za-z]:[\\/]/.test(result) || result.includes('\\')
    || result === '..' || result.startsWith('../') || result.includes('/../')) throw planError(`${name} is invalid`);
  return result;
};
const parseHydrationRequirements = (value: JsonValue | undefined) => {
  if (!Array.isArray(value) || value.length > 256) throw planError('checkout hydration requirements are invalid');
  const requirements = value.map((entry) => {
    if (!isPlainObject(entry) || !hasExactKeys(entry, ['kind', 'path', 'endpoint'])
      || !isAuxiliaryKind(entry.kind) || !isPlainObject(entry.endpoint)
      || !hasExactKeys(entry.endpoint, ['displayUrl', 'fingerprint'])) {
      throw planError('checkout hydration requirement is invalid');
    }
    assertSafeDisplayEndpoint(entry.endpoint.displayUrl);
    return {
      kind: entry.kind,
      path: parseCheckoutPath(entry.path),
      endpoint: {
        displayUrl: requiredString(entry.endpoint.displayUrl, 'auxiliary endpoint displayUrl'),
        fingerprint: parseFingerprint(entry.endpoint.fingerprint, 'auxiliary endpoint fingerprint'),
      },
    };
  });
  const keys = requirements.map((entry) => `${entry.kind}\0${entry.path}\0${entry.endpoint.fingerprint}`);
  if (new Set(keys).size !== keys.length) throw planError('checkout hydration requirements must be unique');
  return requirements;
};
const parseHydrationTransfers = (value: JsonValue | undefined, requirements: HydrationRequirement[]) => {
  if (!Array.isArray(value) || value.length > 256) throw planError('checkout hydration transfers are invalid');
  const transfers = value.map((entry) => {
    if (!isPlainObject(entry) || !hasExactKeys(entry, ['kind', 'path', 'endpoint', 'rawEndpoint'], ['derivedFromRemote'])
      || !isAuxiliaryKind(entry.kind) || !isPlainObject(entry.endpoint) || (entry.derivedFromRemote !== undefined && !isString(entry.derivedFromRemote))
      || !hasExactKeys(entry.endpoint, ['displayUrl', 'fingerprint'])) {
      throw planError('checkout hydration transfer is invalid');
    }
    const rawEndpoint = requiredString(entry.rawEndpoint, 'auxiliary raw endpoint');
    assertSafeExistingEndpoint(rawEndpoint);
    const transfer = {
      kind: entry.kind,
      path: parseCheckoutPath(entry.path),
      endpoint: {
        displayUrl: requiredString(entry.endpoint.displayUrl, 'auxiliary endpoint displayUrl'),
        fingerprint: parseFingerprint(entry.endpoint.fingerprint, 'auxiliary endpoint fingerprint'),
      },
      rawEndpoint,
    };
    if (redactRemoteUrl(rawEndpoint) !== transfer.endpoint.displayUrl
      || fingerprintRemoteUrl(rawEndpoint) !== transfer.endpoint.fingerprint) {
      throw planError('checkout hydration transfer endpoint is invalid');
    }
    return withDerivedFromRemote(transfer, isString(entry.derivedFromRemote) ? entry.derivedFromRemote : undefined);
  });
  const requirementKeys = new Set(requirements.map((entry) => JSON.stringify(entry)));
  if (transfers.some(({ rawEndpoint: _rawEndpoint, derivedFromRemote: _derivedFromRemote, ...entry }) => !requirementKeys.has(JSON.stringify(entry)))) {
    throw planError('checkout hydration transfers do not match requirements');
  }
  const transferKeys = transfers.map((entry) => `${entry.kind}\0${entry.path}\0${entry.endpoint.fingerprint}`);
  if (new Set(transferKeys).size !== transferKeys.length) throw planError('checkout hydration transfers must be unique');
  return transfers;
};
const parseCloneProviderAccount = (value: JsonValue | undefined, parsedEndpoint: ReturnType<typeof normalizeGitRemoteEndpoint>, providers: typeof sourceControlProviderDescriptors) => {
  if (value === undefined) return null;
  if (!isPlainObject(value) || !hasExactKeys(value, ['provider', 'instance', 'accountId'])
    || !isString(value.provider) || !providers.has(value.provider)) throw planError('Provider account is invalid');
  let instance;
  try { instance = normalizeSourceControlProviderInstance(value.provider, isString(value.instance) ? value.instance : '', providers); }
  catch { throw planError('Provider account instance is invalid'); }
  const descriptor = providers.get(value.provider);
  if (descriptor === null) throw new TypeError('Registered provider descriptor is missing');
  const origin = descriptor.instance.origin(instance);
  if (origin.hostname !== parsedEndpoint.host) throw planError('Provider account does not match the clone endpoint');
  const accountId = requiredString(value.accountId, 'provider accountId');
  if (accountId !== value.accountId || /[\0\r\n]/.test(accountId)) throw planError('Provider account is invalid');
  return { provider: value.provider, instance, accountId };
};

const parseAuxiliaryGrants = (value: JsonValue | undefined) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 256) throw planError('auxiliaryGrants is invalid');
  const grants = value.map((grant) => {
    if (!isPlainObject(grant)
      || !hasExactKeys(grant, ['kind', 'endpoint', 'transportMode'], ['credentialId', 'unverifiedConfirmed'])
      || !isAuxiliaryKind(grant.kind)
      || !isPlainObject(grant.endpoint)
      || !hasExactKeys(grant.endpoint, ['displayUrl', 'fingerprint'])) {
      throw planError('auxiliary grant is invalid');
    }
    const transportMode = parseTransportMode(grant.transportMode);
    assertSafeDisplayEndpoint(grant.endpoint.displayUrl);
    const parsed: AuxiliaryGrant = {
      kind: grant.kind,
      endpoint: {
        displayUrl: requiredString(grant.endpoint.displayUrl, 'auxiliary endpoint displayUrl'),
        fingerprint: parseFingerprint(grant.endpoint.fingerprint, 'auxiliary endpoint fingerprint'),
      },
      transportMode,
    };
    if (transportMode === 'managed') parsed.credentialId = requiredString(grant.credentialId, 'auxiliary credentialId');
    else if (Object.hasOwn(grant, 'credentialId')) throw planError('credentialId is not allowed for credential-free auxiliary grant');
    if (transportMode === 'system') {
      if (grant.unverifiedConfirmed !== true) throw planError('Explicit confirmation of unverified System Git is required for every auxiliary grant');
      parsed.unverifiedConfirmed = true;
    } else if (Object.hasOwn(grant, 'unverifiedConfirmed')) {
      throw planError('System confirmation is not allowed for this auxiliary grant');
    }
    if (transportMode === 'anonymous' && normalizeGitRemoteEndpoint(parsed.endpoint.displayUrl).protocol !== 'https') {
      throw planError('Anonymous Git transport requires HTTPS', 501, 'RUNTIME_UNSUPPORTED');
    }
    return parsed;
  });
  const keys = grants.map((grant) => `${grant.kind}\0${grant.endpoint.fingerprint}`);
  if (new Set(keys).size !== keys.length) throw planError('auxiliary grants must be unique');
  return grants;
};
const isSafeTransferEndpoint = (value: string, providers: typeof sourceControlProviderDescriptors | null = null, { httpsName = false } = {}) => {
  if (value.length > 4096 || /[\0-\x20\x7f]/.test(value)) return false;
  if (!value.includes('://')) {
    const match = value.match(/^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?:([^\s:\\]+)$/);
    return match !== null && !/[?#]/.test(value) && !capture(match, 1).startsWith('-')
      && capture(match, 1).split('/').every((part) => part && part !== '.' && part !== '..');
  }
  let parsed;
  let pathname;
  try {
    parsed = new URL(value);
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    return false;
  }
  const loopbackHttp = parsed.protocol === 'http:' && loopbackHttpPermitted(parsed.hostname, providers);
  return (['https:', 'ssh:'].includes(parsed.protocol) || loopbackHttp)
    && (!parsed.username || ((parsed.protocol === 'ssh:' || httpsName) && /^[A-Za-z0-9._][A-Za-z0-9._-]*$/.test(parsed.username)))
    && !parsed.password && !parsed.search && !parsed.hash
    && Boolean(parsed.hostname) && Boolean(parsed.pathname) && parsed.pathname !== '/'
    && /^[\x20-\x5b\x5d-\x7e\u0080-\uffff]*$/.test(pathname)
    && pathname.split('/').slice(1).every((part) => part && part !== '.' && part !== '..');
};
const assertSafeExistingEndpoint = (endpoint: JsonValue | undefined, providers: typeof sourceControlProviderDescriptors | null = null, options: { httpsName: boolean } | undefined = undefined) => {
  if (!isSafeTransferEndpoint(requiredString(endpoint, 'Git endpoint'), providers, options)) throw planError('Git endpoint is invalid');
};
const assertSafeRemoteEndpoint = (endpoint: string, providers: typeof sourceControlProviderDescriptors, transportMode: TransportMode) => {
  try {
    assertSafeExistingEndpoint(endpoint, providers, { httpsName: transportMode === 'system' });
  } catch (error) {
    let parsed = null;
    try { parsed = new URL(endpoint); } catch { parsed = null; }
    if (parsed && parsed.protocol !== 'ssh:' && (parsed.username || parsed.password)) {
      parsed.username = '';
      parsed.password = '';
      if (isSafeTransferEndpoint(parsed.href, providers)) {
        throw planError('Git remote URL has a name before @', 400, 'INVALID_GIT_REMOTE_USERINFO');
      }
    }
    throw error;
  }
};
const assertSafeDisplayEndpoint = (endpoint: JsonValue | undefined) => {
  const value = requiredString(endpoint, 'Git endpoint');
  if (!isSafeTransferEndpoint(value) || (value.includes('://') && new URL(value).username)) {
    throw planError('Git endpoint is invalid');
  }
};
const parseExactRef = (value: JsonValue | undefined, name: string, namespaces: string[]) => {
  const ref = requiredString(value, name);
  if (ref.startsWith('+') || ref.includes(':') || ref.endsWith('.') || ref.includes('@{') || ref === '@'
    || !REF_COMPONENT_PATTERN.test(ref)
    || !namespaces.some((namespace) => ref.startsWith(namespace) && ref.length > namespace.length)) {
    throw planError(`${name} is invalid`);
  }
  return ref;
};

export const isChangeReviewRemote = (authority: Pick<TransportAuthority, 'primaryOf'> | null | undefined, providers = sourceControlProviderDescriptors) => (
  Array.isArray(authority?.primaryOf)
  && authority.primaryOf.some((id) => providers.get(id)?.capabilities.createVia === 'push')
);

const REVIEW_OPTION_RE = /^[A-Za-z0-9._-]{1,128}$/;
const REVIEW_HASHTAGS_MAX = 16;
const isReviewHashtags = (value: unknown): value is string[] => isArray(value)
  && value.length <= REVIEW_HASHTAGS_MAX
  && !value.some((tag) => !isString(tag) || !REVIEW_OPTION_RE.test(tag));
const CHANGE_REF_RE = /^refs\/changes\/(\d{2})\/([1-9]\d{0,9})\/([1-9]\d{0,5})$/;
const isChangeRef = (ref: string) => {
  const match = CHANGE_REF_RE.exec(ref);
  return match !== null && capture(match, 2).padStart(2, '0').slice(-2) === match[1];
};

const parseReviewPush = (value: JsonValue | undefined) => {
  if (!isPlainObject(value) || !hasExactKeys(value, ['target'], ['topic', 'wip', 'private', 'hashtags'])) {
    throw planError('review is invalid');
  }
  const target = requiredString(value.target, 'review target');
  if (target !== value.target || /[%,]/.test(target)) throw planError('review target is invalid');
  parseExactRef(`refs/for/${target}`, 'review target', ['refs/for/']);
  const review: ReviewPush = { target };
  if (value.topic !== undefined) {
    if (!isString(value.topic) || !REVIEW_OPTION_RE.test(value.topic)) throw planError('review topic is invalid');
    review.topic = value.topic;
  }
  for (const flag of ['wip', 'private'] as const) {
    if (value[flag] === undefined) continue;
    if (!isBoolean(value[flag])) throw planError(`review ${flag} is invalid`);
    review[flag] = value[flag];
  }
  if (value.hashtags !== undefined) {
    if (!isReviewHashtags(value.hashtags)) {
      throw planError('review hashtags are invalid');
    }
    review.hashtags = [...new Set(value.hashtags)];
  }
  return review;
};
const reviewRefspec = (sourceSha: string, review: ReviewPush) => {
  const options = [
    ...(review.topic ? [`topic=${review.topic}`] : []),
    ...(review.wip ? ['wip'] : []),
    ...(review.private ? ['private'] : []),
    ...(review.hashtags ?? []).map((tag) => `t=${tag}`),
  ];
  return `${sourceSha}:refs/for/${review.target}${options.length ? `%${options.join(',')}` : ''}`;
};

const parseRemoteFetchMapping = (remoteName: string, output: string) => {
  if (remoteName.length > 512) throw planError('Remote Fetch remote name is invalid');
  parseExactRef(`refs/remotes/${remoteName}/branch`, 'remote name', ['refs/remotes/']);
  const mapping = `refs/heads/*:refs/remotes/${remoteName}/*`;
  if (output !== `${mapping}\0` && output !== `+${mapping}\0`) {
    throw planError('Remote Fetch requires one configured heads-to-remote-tracking mapping', 400, 'INVALID_REQUEST');
  }
  return { refspec: output.slice(0, -1), force: output.startsWith('+') };
};
const parseCloneEndpoint = (value: JsonValue | undefined, providers: typeof sourceControlProviderDescriptors, transportMode: TransportMode) => {
  const endpoint = requiredString(value, 'remoteUrl');
  if (!isSafeTransferEndpoint(endpoint, providers, { httpsName: transportMode === 'system' })) throw planError('remoteUrl is invalid');
  return endpoint;
};
const dotGitCloneEndpoint = (endpoint: string, dotGitOrigins: URL[]) => {
  if (!endpoint.startsWith('https://')) return endpoint;
  const parsed = new URL(endpoint);
  const onDotGitHost = dotGitOrigins.some((origin) => origin.host === parsed.host);
  if (!onDotGitHost || /\.git$/i.test(parsed.pathname)) return endpoint;
  return `${endpoint}.git`;
};
const pathExists = async (target: string, fsImpl: typeof fs) => {
  try {
    await fsImpl.stat(target);
    return true;
  } catch (error) {
    if (hasMissingFileCode(error)) return false;
    throw error;
  }
};
const parseTransportMode = (value: JsonValue | undefined): TransportMode => {
  if (value !== 'managed' && value !== 'system' && value !== 'anonymous') throw planError('transportMode is invalid');
  return value;
};
const publicTransport = (mode: TransportMode) => mode === 'anonymous' ? { mode, verification: { status: 'anonymous' } } : mode === 'managed'
  ? { mode, verification: { status: 'verified', method: 'credential' } }
  : { mode, verification: { status: 'unverified', reason: 'system-credentials' } };
function assertRuntimeIdentity(value: NetworkRuntimeIdentity | undefined): asserts value is NetworkRuntimeIdentity {
  if (!isPlainObject(value) || !hasExactKeys(value, ['id', 'platform'], ['label'])) {
    throw new TypeError('Git network operation runtime identity is invalid');
  }
  requiredString(value.id, 'runtime identity id');
  requiredString(value.platform, 'runtime identity platform');
  if (value.label !== undefined) requiredString(value.label, 'runtime identity label');
}

export function createNetworkOperationPlanner({
  validateGitTransportContext,
  validateManagedSshCredential,
  resolveSourceControlAccount,
  sourceControlProviders = sourceControlProviderDescriptors,
  contributorProvenance,
  resolveRef,
  resolveSymbolicRef = async () => null,
  resolveRemoteFetchMapping,
  checkBranchName,
  inspectCheckoutHydration,
  runtimeIdentity,
  idFactory = () => `git_${crypto.randomUUID()}`,
  fsImpl = fs,
  pathImpl = path,
}: PlannerOptions = {}) {
  if (!(validateGitTransportContext instanceof Function)
    || !(resolveRef instanceof Function)
    || !(resolveSymbolicRef instanceof Function)
    || !(idFactory instanceof Function)) {
    throw new TypeError('Git network operation planner dependencies are invalid');
  }
  assertRuntimeIdentity(runtimeIdentity);
  const frozenRuntimeIdentity = cloneAndFreeze(runtimeIdentity);
  const contributorSelections = new Map<string, ContributorSelection>();
  const pruneContributorSelections = () => {
    const now = Date.now();
    for (const [id, selection] of contributorSelections) {
      if (selection.expiresAt <= now) contributorSelections.delete(id);
    }
    while (contributorSelections.size >= 256) {
      const oldest = contributorSelections.keys().next();
      if (oldest.done) throw new Error('Contributor selection capacity has no oldest entry');
      contributorSelections.delete(oldest.value);
    }
  };
  const readContributor = async (directory: string) => {
    if (!(contributorProvenance?.read instanceof Function)) return null;
    const record = await contributorProvenance.read(directory);
    return record.provenance?.kind === 'contributor-fork' ? record : null;
  };
  const contributorError = (code: string, message: string) => planError(message, 409, code);
  const createOperationId = () => {
    const operationId = requiredString(idFactory(), 'operationId');
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(operationId)) throw planError('operationId is invalid');
    return operationId;
  };

  const bundlePlans = <Target extends JsonObject, Internal extends JsonObject>({ operationId, endpoint, transportMode, transport, target, internal }: {
    operationId: string;
    endpoint?: string;
    transportMode?: TransportMode;
    transport?: ReturnType<typeof publicTransport> | { fetch: ReturnType<typeof publicTransport>; push: ReturnType<typeof publicTransport> };
    target: Target;
    internal: Internal;
  }) => {
    const publicPlan = {
      operationId,
      runtimeIdentity: frozenRuntimeIdentity,
      transport: transport ?? publicTransport(occupied(transportMode)),
      target,
      completedSteps: [],
      state: 'planned',
    };
    const internalPlan: typeof publicPlan & Internal & { rawEndpoint?: string } = { ...publicPlan, ...internal };
    if (endpoint) internalPlan.rawEndpoint = endpoint;
    return Object.freeze({
      internalPlan: cloneAndFreeze(internalPlan),
      publicPlan: cloneAndFreeze(publicPlan),
    });
  };

  const planSync = async (input: UncheckedNetworkInput) => {
    if (!hasExactKeys(input, [
      'operation', 'directory', 'repositoryId', 'bindingRevision', 'configRevision', 'fetch', 'pull', 'push',
    ])) throw planError('Git sync operation input is invalid');
    const directory = requiredString(input.directory, 'directory');
    const contributor = await readContributor(directory);
    if (contributor) {
      if (hasSystemTransport(input.fetch) || hasSystemTransport(input.push)) {
        throw contributorError('CONTRIBUTOR_MANAGED_TRANSPORT_REQUIRED', 'Contributor transfers require managed credentials');
      }
      throw contributorError('DESTINATION_SELECTION_REQUIRED', 'Contributor push destination selection is required');
    }
    const repositoryId = requiredString(input.repositoryId, 'repositoryId');
    const configRevision = parseDigest(input.configRevision, 'configRevision');
    if (!isSafeInteger(input.bindingRevision) || input.bindingRevision < 0) {
      throw planError('bindingRevision is required');
    }
    const bindingRevision = input.bindingRevision;
    if (!isPlainObject(input.fetch)
      || !hasExactKeys(input.fetch, ['remote', 'sourceRef', 'destinationRef', 'transportMode'])
      || !isPlainObject(input.pull)
      || !hasExactKeys(input.pull, ['destinationRef'])
      || !isPlainObject(input.push)
      || !hasExactKeys(input.push, ['remote', 'sourceRef', 'destinationRef', 'transportMode'], [
        'forceWithLease',
      ])) {
      throw planError('Git sync targets are invalid');
    }
    const fetchRemote = parseRemote(input.fetch.remote);
    const pushRemote = parseRemote(input.push.remote);
    const fetchSourceRef = parseExactRef(input.fetch.sourceRef, 'fetch sourceRef', ['refs/heads/', 'refs/tags/']);
    const fetchDestinationRef = parseExactRef(input.fetch.destinationRef, 'fetch destinationRef', ['refs/remotes/']);
    const pullDestinationRef = parseExactRef(input.pull.destinationRef, 'pull destinationRef', ['refs/heads/']);
    const pushSourceRef = parseExactRef(input.push.sourceRef, 'push sourceRef', ['refs/heads/']);
    const pushDestinationRef = parseExactRef(input.push.destinationRef, 'push destinationRef', ['refs/heads/', 'refs/tags/']);
    if (pullDestinationRef !== pushSourceRef) {
      throw planError('Sync pull destination and push source must match');
    }
    const fetchTransportMode = parseTransportMode(input.fetch.transportMode);
    const pushTransportMode = parseTransportMode(input.push.transportMode);
    if (pushTransportMode === 'anonymous') throw planError('Anonymous Git transport is read-only', 400, 'INVALID_REQUEST');
    let forceWithLease;
    if (input.push.forceWithLease !== undefined) {
      if (!isPlainObject(input.push.forceWithLease)
        || !hasExactKeys(input.push.forceWithLease, ['expectedRemoteSha'])) {
        throw planError('forceWithLease is invalid');
      }
      forceWithLease = {
        expectedRemoteSha: parseSha(input.push.forceWithLease.expectedRemoteSha, 'expectedRemoteSha'),
      };
    }

    const authorityInput = (remote: NetworkRemote, endpointKind: 'fetch' | 'push') => ({
      directory,
      repositoryId,
      bindingRevision,
      configRevision,
      remote: remote.name,
      endpointKind,
    });
    const fetchAuthority = await validateGitTransportContext(authorityInput(fetchRemote, 'fetch'));
    const pushAuthority = await validateGitTransportContext(authorityInput(pushRemote, 'push'));
    const validateAuthority = (authority: TransportAuthority, remote: NetworkRemote, transportMode: TransportMode) => {
      const transportRevision = parseDigest(authority.transportRevision, 'transportRevision');
      assertSafeRemoteEndpoint(authority.endpoint, sourceControlProviders, authority.transportMode);
      if (transportMode === 'anonymous' && (authority.credentialId !== undefined
        || normalizeGitRemoteEndpoint(redactRemoteUrl(authority.endpoint)).protocol !== 'https')) {
        throw planError('Anonymous Git transport requires credential-free HTTPS', 501, 'RUNTIME_UNSUPPORTED');
      }
      if (authority.endpointFingerprint !== remote.endpoint.fingerprint
        || redactRemoteUrl(authority.endpoint) !== remote.endpoint.displayUrl
        || authority.transportMode !== transportMode
        || (transportMode === 'managed' && !authority.credentialId)) {
        throw planError('Git network operation authority changed', 409, 'GIT_NETWORK_OPERATION_AUTHORITY_CHANGED');
      }
      return transportRevision;
    };
    const fetchTransportRevision = validateAuthority(fetchAuthority, fetchRemote, fetchTransportMode);
    const pushTransportRevision = validateAuthority(pushAuthority, pushRemote, pushTransportMode);
    const currentHeadRef = await resolveSymbolicRef(directory);
    if (currentHeadRef !== pullDestinationRef) {
      throw planError('Sync destination is not the checked out branch', 409, 'GIT_NETWORK_OPERATION_AUTHORITY_CHANGED');
    }
    const destinationSha = parseSha(await resolveRef(directory, pullDestinationRef), 'resolved destination ref');
    const operationId = createOperationId();
    const publicRemote = (remote: NetworkRemote, authority: TransportAuthority) => ({
      name: remote.name,
      endpoint: {
        displayUrl: redactRemoteUrl(authority.endpoint),
        fingerprint: authority.endpointFingerprint,
      },
    });
    const pushTarget: ReturnType<typeof publicRemote> & { sourceRef: string; destinationRef: string; forceWithLease?: ForceWithLease } = {
      ...publicRemote(pushRemote, pushAuthority),
      sourceRef: pushSourceRef,
      destinationRef: pushDestinationRef,
    };
    if (forceWithLease) pushTarget.forceWithLease = forceWithLease;
    const target = {
      operation: 'sync',
      repositoryId,
      bindingRevision: input.bindingRevision,
      configRevision,
      fetch: {
        ...publicRemote(fetchRemote, fetchAuthority),
        sourceRef: fetchSourceRef,
        destinationRef: fetchDestinationRef,
      },
      pull: { destinationRef: pullDestinationRef },
      push: pushTarget,
    };
    const internalTarget = (targetValue: SyncInputTarget, authority: TransportAuthority, transportMode: TransportMode, transportRevision: string, endpointKind: 'fetch' | 'push') => {
      const operationTarget: SyncInternalTarget = {
        operation: endpointKind === 'fetch' ? 'fetch' : 'push',
        repositoryId,
        bindingRevision,
        configRevision,
        remote: targetValue.remote,
        sourceRef: targetValue.sourceRef,
        destinationRef: targetValue.destinationRef,
      };
      if (targetValue.forceWithLease) operationTarget.forceWithLease = targetValue.forceWithLease;
      const value: Omit<ExistingInternal, 'endpointKind'> & { target: typeof operationTarget; endpointKind: 'fetch' | 'push'; rawEndpoint: string } = {
        directory,
        target: operationTarget,
        endpointKind,
        rawEndpoint: authority.endpoint,
        transportMode,
        transportRevision,
      };
      if (authority.credentialId) value.credentialId = authority.credentialId;
      return value;
    };
    return bundlePlans({
      operationId,
      transport: {
        fetch: publicTransport(fetchTransportMode),
        push: publicTransport(pushTransportMode),
      },
      target,
      internal: {
        directory,
        destinationSha,
        fetch: internalTarget(input.fetch, fetchAuthority, fetchTransportMode, fetchTransportRevision, 'fetch'),
        push: internalTarget({ ...input.push, forceWithLease }, pushAuthority, pushTransportMode, pushTransportRevision, 'push'),
      },
    });
  };

  const planExisting = async (input: UncheckedNetworkInput & { operation: string }) => {
    const remoteFetch = input.operation === 'fetch' && input.fetchScope === 'remote';
    const reviewPush = input.operation === 'push' && Object.hasOwn(input, 'review');
    const pushMutation = input.operation === 'push' || input.operation === 'delete-remote-branch';
    const optional = input.operation === 'push'
      ? (reviewPush ? ['destinationRef'] : ['forceWithLease', 'configureUpstream', 'destinationSelectionId']) : [];
    if (input.operation === 'fetch') optional.push('fetchScope');
    const required = [
      'operation', 'directory', 'repositoryId', 'bindingRevision', 'configRevision',
      'remote', 'transportMode',
    ];
    if (reviewPush) required.push('review');
    else if (!remoteFetch) required.push('destinationRef');
    if (!remoteFetch && input.operation !== 'delete-remote-branch') required.push('sourceRef');
    if (!hasExactKeys(input, required, optional)) throw planError('Git network operation input is invalid');
    if (input.operation === 'fetch' && input.fetchScope !== undefined && input.fetchScope !== 'ref' && input.fetchScope !== 'remote') {
      throw planError('fetchScope is invalid');
    }
    const operation = input.operation;
    const directory = requiredString(input.directory, 'directory');
    const contributor = await readContributor(directory);
    const repositoryId = requiredString(input.repositoryId, 'repositoryId');
    const configRevision = parseDigest(input.configRevision, 'configRevision');
    const remote = parseRemote(input.remote);
    const sourceNamespaces = operation === 'fetch' ? ['refs/heads/', 'refs/tags/', 'refs/changes/'] : ['refs/heads/', 'refs/tags/'];
    const destinationNamespaces = operation === 'fetch'
      ? ['refs/remotes/', 'refs/heads/', 'refs/tags/']
      : operation === 'pull' || operation === 'delete-remote-branch' ? ['refs/heads/'] : ['refs/heads/', 'refs/tags/'];
    const sourceRef = remoteFetch || operation === 'delete-remote-branch'
      ? undefined
      : parseExactRef(input.sourceRef, 'sourceRef', sourceNamespaces);
    const changeRefFetch = operation === 'fetch' && sourceRef?.startsWith('refs/changes/');
    if (changeRefFetch && !isChangeRef(occupied(sourceRef))) throw planError('sourceRef is invalid');
    const review = reviewPush ? parseReviewPush(input.review) : undefined;
    if (review && !occupied(sourceRef).startsWith('refs/heads/')) throw planError('A push for review sends a branch');
    if (review && input.destinationRef !== undefined && input.destinationRef !== `refs/for/${review.target}`) {
      throw planError('destinationRef is invalid');
    }
    const destinationRef = remoteFetch ? undefined
      : review ? `refs/for/${review.target}`
        : parseExactRef(input.destinationRef, 'destinationRef', destinationNamespaces);
    const transportMode = parseTransportMode(input.transportMode);
    if (pushMutation && transportMode === 'anonymous') throw planError('Anonymous Git transport is read-only', 400, 'INVALID_REQUEST');
    if (contributor && operation === 'delete-remote-branch') {
      throw contributorError('DESTINATION_SELECTION_REQUIRED', 'Contributor remote deletion requires an exact managed destination selection');
    }
    if (contributor && transportMode === 'system') {
      throw contributorError('CONTRIBUTOR_MANAGED_TRANSPORT_REQUIRED', 'Contributor transfers require managed credentials');
    }
    if (input.configureUpstream !== undefined && !isBoolean(input.configureUpstream)) {
      throw planError('configureUpstream is invalid');
    }
    if (input.configureUpstream === true
      && (operation !== 'push' || !occupied(sourceRef).startsWith('refs/heads/') || !occupied(destinationRef).startsWith('refs/heads/'))) {
      throw planError('configureUpstream requires branch refs');
    }
    if (!isSafeInteger(input.bindingRevision) || input.bindingRevision < 0) {
      throw planError('bindingRevision is required');
    }
    let forceWithLease;
    if (input.forceWithLease !== undefined) {
      if (operation !== 'push'
        || !isPlainObject(input.forceWithLease)
        || !hasExactKeys(input.forceWithLease, ['expectedRemoteSha'])) {
        throw planError('forceWithLease is invalid');
      }
      forceWithLease = {
        expectedRemoteSha: parseSha(input.forceWithLease.expectedRemoteSha, 'expectedRemoteSha'),
      };
    }

    const endpointKind = pushMutation ? 'push' : 'fetch';
    const authority = await validateGitTransportContext({
      directory,
      repositoryId,
      bindingRevision: input.bindingRevision,
      configRevision,
      remote: remote.name,
      endpointKind,
    });
    const transportRevision = parseDigest(authority.transportRevision, 'transportRevision');
    assertSafeRemoteEndpoint(authority.endpoint, sourceControlProviders, authority.transportMode);
    if (transportMode === 'anonymous' && (authority.credentialId !== undefined
      || normalizeGitRemoteEndpoint(redactRemoteUrl(authority.endpoint)).protocol !== 'https')) {
      throw planError('Anonymous Git transport requires credential-free HTTPS', 501, 'RUNTIME_UNSUPPORTED');
    }
    if (authority.endpointFingerprint !== remote.endpoint.fingerprint
      || redactRemoteUrl(authority.endpoint) !== remote.endpoint.displayUrl
      || authority.transportMode !== transportMode) {
      throw planError('Git network operation authority changed', 409, 'GIT_NETWORK_OPERATION_AUTHORITY_CHANGED');
    }
    if (transportMode === 'managed' && !authority.credentialId) {
      throw planError('Managed Git transport credential is required', 409, 'GIT_NETWORK_OPERATION_AUTHORITY_CHANGED');
    }
    if ((review || changeRefFetch) && !isChangeReviewRemote(authority, sourceControlProviders)) {
      throw planError('Review refs are only available on the primary remote of a change host', 400, 'INVALID_REQUEST');
    }
    if (review) {
      if (!(checkBranchName instanceof Function)) throw planError('Push for review is unavailable', 501, 'RUNTIME_UNSUPPORTED');
      if (await checkBranchName(directory, review.target) !== review.target) throw planError('review target is invalid');
    }
    let fetchMapping;
    if (remoteFetch) {
      if (!(resolveRemoteFetchMapping instanceof Function)) throw planError('Remote Fetch mapping is unavailable', 409, 'STALE_CONFIG');
      fetchMapping = parseRemoteFetchMapping(remote.name, await resolveRemoteFetchMapping(directory, remote.name));
    }
    const sourceSha = operation === 'push'
      ? parseSha(await resolveRef(directory, occupied(sourceRef)), 'resolved source ref')
      : undefined;
    if (contributor && operation === 'push') {
      if (!input.destinationSelectionId) {
        throw contributorError('DESTINATION_SELECTION_REQUIRED', 'Contributor push destination selection is required');
      }
      const selectionId = requiredString(input.destinationSelectionId, 'destinationSelectionId');
      pruneContributorSelections();
      const selection = contributorSelections.get(selectionId);
      const exact = selection
        && selection.worktreeId === contributor.worktreeId
        && selection.provenanceRevision === contributor.revision
        && selection.repositoryId === repositoryId
        && selection.bindingRevision === input.bindingRevision
        && selection.configRevision === configRevision
        && selection.sourceSha === sourceSha
        && selection.remoteName === remote.name
        && selection.endpointFingerprint === authority.endpointFingerprint
        && selection.destinationRef === destinationRef;
      if (!exact) throw contributorError('DESTINATION_SELECTION_REQUIRED', 'Contributor push destination selection is required');
      contributorSelections.delete(selectionId);
    }
    let destinationSha;
    if (operation === 'pull') {
      const currentHeadRef = await resolveSymbolicRef(directory);
      if (currentHeadRef !== destinationRef) {
        throw planError('Pull destination is not the checked out branch', 409, 'GIT_NETWORK_OPERATION_AUTHORITY_CHANGED');
      }
      destinationSha = parseSha(await resolveRef(directory, occupied(destinationRef)), 'resolved destination ref');
    }
    const operationId = createOperationId();
    const target: ExistingTarget = {
      operation,
      repositoryId,
      bindingRevision: input.bindingRevision,
      configRevision,
      remote: {
        name: remote.name,
        endpoint: {
          displayUrl: redactRemoteUrl(authority.endpoint),
          fingerprint: authority.endpointFingerprint,
        },
      },
    };
    if (remoteFetch) {
      target.fetchScope = 'remote';
      if (fetchMapping === undefined) throw new TypeError('Remote Fetch mapping is missing');
      target.force = fetchMapping.force;
    } else {
      target.destinationRef = occupied(destinationRef);
      if (operation === 'fetch' && input.fetchScope === 'ref') target.fetchScope = 'ref';
    }
    if (sourceRef) target.sourceRef = sourceRef;
    if (forceWithLease) target.forceWithLease = forceWithLease;
    if (input.configureUpstream === true) target.configureUpstream = true;
    const internal: ExistingInternal = {
      directory,
      endpointKind,
      transportMode,
      transportRevision,
    };
    if (fetchMapping) internal.fetchRefspec = fetchMapping.refspec;
    if (sourceSha) internal.sourceSha = sourceSha;
    if (review) internal.pushRefspec = reviewRefspec(occupied(sourceSha), review);
    if (review || changeRefFetch) internal.changeReviewRemote = true;
    if (contributor) {
      internal.contributorAuthority = {
        worktreeId: contributor.worktreeId,
        revision: contributor.revision,
      };
    }
    if (destinationSha) internal.destinationSha = destinationSha;
    if (authority.credentialId) internal.credentialId = authority.credentialId;
    return bundlePlans({
      operationId,
      endpoint: authority.endpoint,
      transportMode,
      target,
      internal,
    });
  };

  const planClone = async (input: UncheckedNetworkInput) => {
    if (!hasExactKeys(
      input,
      ['operation', 'remoteUrl', 'destinationPath', 'transportMode'],
      ['credentialAccount', 'providerAccount', 'sshCredentialId', 'unverifiedConfirmed', 'gitIdentityId', 'auxiliaryGrants'],
    )) throw planError('Git clone input is invalid');
    const transportMode = parseTransportMode(input.transportMode);
    const endpoint = parseCloneEndpoint(input.remoteUrl, sourceControlProviders, transportMode);
    const dotGitOrigins: URL[] = [];
    const noteDotGitInstance = (provider: string, instance: string) => {
      const descriptor = sourceControlProviders.get(provider);
      if (descriptor?.transport.appendDotGitToHttpsClone) dotGitOrigins.push(descriptor.instance.origin(instance));
    };
    for (const descriptor of sourceControlProviders.list()) {
      for (const instance of descriptor.instance.defaultInstances) noteDotGitInstance(descriptor.id, instance);
    }
    let credentialId;
    if (transportMode === 'system') {
      if (input.unverifiedConfirmed !== true || input.credentialAccount !== undefined || Object.hasOwn(input, 'sshCredentialId')) {
        throw planError('Explicit confirmation of unverified System Git is required');
      }
    } else if (transportMode === 'anonymous') {
      if (Object.hasOwn(input, 'credentialAccount') || Object.hasOwn(input, 'sshCredentialId') || Object.hasOwn(input, 'unverifiedConfirmed')) throw planError('Anonymous transport does not accept credentials or System confirmation');
      if (normalizeGitRemoteEndpoint(endpoint).protocol !== 'https') throw planError('Anonymous Git transport requires HTTPS', 501, 'RUNTIME_UNSUPPORTED');
    } else {
      if (input.unverifiedConfirmed !== undefined) throw planError('System confirmation is not allowed for managed transport');
      const parsedEndpoint = normalizeGitRemoteEndpoint(endpoint);
      if (parsedEndpoint.protocol === 'ssh') {
        if (Object.hasOwn(input, 'credentialAccount')) throw planError('Managed SSH clone requires a host credential reference, not a provider account');
        credentialId = requiredString(input.sshCredentialId, 'SSH credential reference');
        if (!(validateManagedSshCredential instanceof Function)) throw planError('Managed SSH inventory is unavailable', 501, 'RUNTIME_UNSUPPORTED');
        try { await validateManagedSshCredential(credentialId); }
        catch { throw planError('Selected managed SSH credential is unavailable', 400, 'INVALID_REQUEST'); }
      } else {
        if (Object.hasOwn(input, 'sshCredentialId')) throw planError('Managed SSH credentials require SSH');
        const account = input.credentialAccount;
        if (!isPlainObject(account) || !hasExactKeys(account, ['provider', 'instance', 'accountId'])
          || !isString(account.provider) || !sourceControlProviders.has(account.provider)) throw planError('An explicit credential account is required');
        let instance;
        try { instance = normalizeSourceControlProviderInstance(account.provider, isString(account.instance) ? account.instance : '', sourceControlProviders); }
        catch { throw planError('Credential account instance is invalid'); }
        const descriptor = sourceControlProviders.get(account.provider);
        if (descriptor === null) throw new TypeError('Registered provider descriptor is missing');
        if (!endpointIsInstanceOrigin(descriptor, descriptor.instance.origin(instance), parsedEndpoint)) {
          throw planError('Credential account does not match the HTTPS endpoint');
        }
        noteDotGitInstance(account.provider, instance);
        const accountId = requiredString(account.accountId, 'credential accountId');
        if (accountId !== account.accountId || /[\0\r\n]/.test(accountId)) throw planError('Credential account is invalid');
        if (!(resolveSourceControlAccount instanceof Function)) {
          throw planError('Managed HTTPS credential inventory is unavailable', 501, 'RUNTIME_UNSUPPORTED');
        }
        const resolved = await resolveSourceControlAccount({ provider: account.provider, instance, accountId });
        const secret = resolved?.secret;
        if (resolved?.credentialId !== accountId || resolved?.status !== 'valid'
          || !isSafeInteger(resolved?.credentialRevision) || resolved.credentialRevision < 1
          || !isString(resolved?.providerUserId) || !resolved.providerUserId.startsWith(`${instance}#`)
          || !isString(secret) || !secret || /[\r\n\0]/.test(secret)) {
          throw planError('Selected managed HTTPS credential is unavailable', 400, 'INVALID_REQUEST');
        }
        credentialId = createHttpsCredentialReference({
          provider: account.provider,
          instance,
          credentialId: resolved.credentialId,
          credentialRevision: resolved.credentialRevision,
          providerUserId: resolved.providerUserId,
        });
      }
    }
    const operationId = createOperationId();
    const destination = pathImpl.resolve(requiredString(input.destinationPath, 'destinationPath'));
    const temporaryDirectory = pathImpl.join(
      pathImpl.dirname(destination),
      `.${pathImpl.basename(destination)}.openchamber-${operationId}.tmp`,
    );
    if (await pathExists(destination, fsImpl)) throw planError('Clone destination already exists');
    if (await pathExists(temporaryDirectory, fsImpl)) throw planError('Clone temporary directory already exists');
    const providerAccount = parseCloneProviderAccount(input.providerAccount, normalizeGitRemoteEndpoint(redactRemoteUrl(endpoint)), sourceControlProviders);
    if (providerAccount) noteDotGitInstance(providerAccount.provider, providerAccount.instance);
    const transferEndpoint = dotGitCloneEndpoint(endpoint, dotGitOrigins);
    const internal: CloneInternal = { destination, temporaryDirectory, transportMode, auxiliaryGrants: parseAuxiliaryGrants(input.auxiliaryGrants) };
    if (providerAccount) internal.providerAccount = providerAccount;
    if (transportMode === 'system') internal.unverifiedConfirmed = true;
    if (credentialId) internal.credentialId = credentialId;
    if (input.gitIdentityId !== undefined) internal.gitIdentityId = requiredString(input.gitIdentityId, 'gitIdentityId');
    return bundlePlans({
      operationId,
      endpoint: transferEndpoint,
      transportMode,
      target: {
        operation: 'clone',
        remote: {
          displayUrl: redactRemoteUrl(transferEndpoint),
          fingerprint: fingerprintRemoteUrl(transferEndpoint),
        },
        destination: {
          displayName: pathImpl.basename(destination),
          fingerprint: crypto.createHash('sha256').update(destination).digest('base64url'),
        },
      },
      internal,
    });
  };

  const planCheckoutHydration = async (input: UncheckedNetworkInput) => {
    if (!hasExactKeys(input, [
      'operation', 'directory', 'repositoryId', 'bindingRevision', 'configRevision', 'remote',
    ])) throw planError('Git checkout hydration input is invalid');
    if (!(inspectCheckoutHydration instanceof Function)) {
      throw planError('Checkout hydration is unavailable', 501, 'RUNTIME_UNSUPPORTED');
    }
    const directory = requiredString(input.directory, 'directory');
    const repositoryId = requiredString(input.repositoryId, 'repositoryId');
    const configRevision = parseDigest(input.configRevision, 'configRevision');
    if (!isSafeInteger(input.bindingRevision) || input.bindingRevision < 0) {
      throw planError('bindingRevision is required');
    }
    const remote = parseRemote(input.remote);
    const authority = await validateGitTransportContext({
      directory,
      repositoryId,
      bindingRevision: input.bindingRevision,
      configRevision,
      remote: remote.name,
      endpointKind: 'fetch',
    });
    assertSafeRemoteEndpoint(authority.endpoint, sourceControlProviders, authority.transportMode);
    if (authority.endpointFingerprint !== remote.endpoint.fingerprint
      || redactRemoteUrl(authority.endpoint) !== remote.endpoint.displayUrl) {
      throw planError('Git checkout hydration source changed', 409, 'GIT_NETWORK_OPERATION_AUTHORITY_CHANGED');
    }
    const expectedHeadSha = parseSha(await resolveRef(directory, 'HEAD'), 'checkout HEAD');
    const { inspection, preparedHydrationFailure } = await inspectForHydrationPlan(inspectCheckoutHydration, { directory, parentEndpoint: authority.endpoint, parentRemoteName: remote.name }, expectedHeadSha);
    if (inspection.headSha !== expectedHeadSha) {
      throw planError('Git checkout changed during hydration planning', 409, 'GIT_NETWORK_OPERATION_AUTHORITY_CHANGED');
    }
    const requirements = parseHydrationRequirements(inspection.requirements);
    const plannedTransfers = parseHydrationTransfers(inspection.transfers, requirements);
    const operationId = createOperationId();
    const target = {
      operation: 'checkout-hydration',
      repositoryId,
      bindingRevision: input.bindingRevision,
      configRevision,
      remote: {
        name: remote.name,
        endpoint: {
          displayUrl: redactRemoteUrl(authority.endpoint),
          fingerprint: authority.endpointFingerprint,
        },
      },
      requirements,
    };
    const internal: ExistingInternal & {
      expectedHeadSha: string;
      plannedRequirements: HydrationRequirement[];
      plannedTransfers: HydrationTransfer[];
      plannedSourceRequired: boolean;
      parentEndpoint: string;
      parentRemoteName: string;
      repositoryAuthority: { directory: string; repositoryId: string; bindingRevision: number; configRevision: string };
      preparedHydrationFailure?: CheckoutHydrationFailure;
    } = {
      directory,
      endpointKind: 'fetch',
      transportMode: authority.transportMode,
      transportRevision: parseDigest(authority.transportRevision, 'transportRevision'),
      expectedHeadSha,
      plannedRequirements: requirements,
      plannedTransfers,
      plannedSourceRequired: inspection.sourceRequired === true,
      parentEndpoint: authority.endpoint,
      parentRemoteName: remote.name,
      repositoryAuthority: {
        directory,
        repositoryId,
        bindingRevision: input.bindingRevision,
        configRevision,
      },
    };
    if (authority.credentialId) internal.credentialId = authority.credentialId;
    if (preparedHydrationFailure) internal.preparedHydrationFailure = preparedHydrationFailure;
    return bundlePlans({
      operationId,
      endpoint: authority.endpoint,
      transportMode: authority.transportMode,
      target,
      internal,
    });
  };

  const planNetworkOperation = async (input: JsonValue) => {
    if (!isNetworkInput(input)) {
      throw planError('Git network operation input is invalid');
    }
    if (input.operation === 'clone') return planClone(input);
    if (input.operation === 'checkout-hydration') return planCheckoutHydration(input);
    if (input.operation === 'sync') return planSync(input);
    return planExisting(input);
  };

  const issueContributorDestination = async (input: JsonValue) => {
    if (!isPlainObject(input) || !hasExactKeys(input, [
      'directory', 'repositoryId', 'bindingRevision', 'configRevision', 'provenanceRevision',
      'remote', 'sourceRef', 'destinationRef', 'transportMode',
    ])) throw planError('Contributor destination selection input is invalid');
    const directory = requiredString(input.directory, 'directory');
    const contributor = await readContributor(directory);
    if (!contributor || contributor.revision !== input.provenanceRevision) {
      throw contributorError('DESTINATION_SELECTION_REQUIRED', 'Contributor push destination selection is required');
    }
    if (input.transportMode !== 'managed') {
      throw contributorError('CONTRIBUTOR_MANAGED_TRANSPORT_REQUIRED', 'Contributor transfers require managed credentials');
    }
    const remote = parseRemote(input.remote);
    if (!isSafeInteger(input.bindingRevision) || input.bindingRevision < 0
      || !isInteger(input.provenanceRevision) || input.provenanceRevision < 1) {
      throw planError('Contributor destination selection revisions are invalid');
    }
    const sourceRef = parseExactRef(input.sourceRef, 'sourceRef', ['refs/heads/']);
    const destinationRef = parseExactRef(input.destinationRef, 'destinationRef', ['refs/heads/', 'refs/tags/']);
    const authority = await validateGitTransportContext({
      directory,
      repositoryId: requiredString(input.repositoryId, 'repositoryId'),
      bindingRevision: input.bindingRevision,
      configRevision: parseDigest(input.configRevision, 'configRevision'),
      remote: remote.name,
      endpointKind: 'push',
    });
    if (authority.transportMode !== 'managed' || !authority.credentialId
      || authority.endpointFingerprint !== remote.endpoint.fingerprint
      || redactRemoteUrl(authority.endpoint) !== remote.endpoint.displayUrl) {
      throw contributorError('GIT_NETWORK_OPERATION_AUTHORITY_CHANGED', 'Git network operation authority changed');
    }
    const sourceSha = parseSha(await resolveRef(directory, sourceRef), 'resolved source ref');
    pruneContributorSelections();
    const selectionId = `git_destination_${crypto.randomUUID()}`;
    contributorSelections.set(selectionId, Object.freeze({
      worktreeId: contributor.worktreeId,
      provenanceRevision: contributor.revision,
      repositoryId: input.repositoryId,
      bindingRevision: input.bindingRevision,
      configRevision: input.configRevision,
      sourceSha,
      remoteName: remote.name,
      endpointFingerprint: authority.endpointFingerprint,
      destinationRef,
      expiresAt: Date.now() + 15 * 60 * 1000,
    }));
    return Object.freeze({ selectionId, provenanceRevision: contributor.revision, sourceSha, expiresInMs: 15 * 60 * 1000 });
  };

  return { planNetworkOperation, issueContributorDestination };
}
