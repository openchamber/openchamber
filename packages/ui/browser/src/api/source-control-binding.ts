import type {
  SourceControlManagedCredentialPresentation,
  SourceControlRepositoryBinding,
  SourceControlRepositoryContext,
  SourceControlRepositoryEndpoint,
} from '@openchamber/ui/lib/source-control/types';
import { isPrivateNetworkHost } from '@openchamber/ui/lib/source-control/privateNetworkHost';

const PROVIDER_ID = /^[a-z][a-z0-9-]{0,31}$/;
const EXTENSION_PROVIDER_PREFIX = 'ext-';

const plain = (value: unknown): value is object => value !== null && Object.prototype.toString.call(value) === '[object Object]'
  && Object.getPrototypeOf(value) === Object.prototype;
const string = (value: unknown): value is string => Object.prototype.toString.call(value) === '[object String]';
const text = (value: unknown): value is string => string(value) && value.length > 0;
const safePresentationText = (value: unknown, maximum = 512): value is string => text(value) && value.length <= maximum
  && value.trim() === value && !/[\0\r\n]/.test(value);

const isProviderId = (value: unknown): value is string => string(value) && PROVIDER_ID.test(value);

export const isExtensionProviderId = (value: unknown): value is string => isProviderId(value) && value.startsWith(EXTENSION_PROVIDER_PREFIX)
  && isProviderId(value.slice(EXTENSION_PROVIDER_PREFIX.length));

export const isProviderUserId = (provider: string, instance: string, value: unknown): value is string => {
  if (typeof value !== 'string' || !value.startsWith(`${instance}#`)) return false;
  const id = value.slice(instance.length + 1);
  return isExtensionProviderId(provider) ? id.length > 0 && id.length <= 256 : /^\d+$/.test(id);
};

const isProviderUsername = (value: unknown): value is string => string(value)
  && /^[\x20-\x39\x3b-\x7e]{1,256}$/.test(value) && value.trim() === value;

const LOOPBACK_V4 = /^127(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const isPresentationLoopbackHost = (hostname: string) => {
  const value = hostname.toLowerCase();
  return value === 'localhost' || value === '::1' || value === '[::1]' || LOOPBACK_V4.test(value);
};
const normalizedPresentationInstance = (value: { instance: string }) => {
  if (!value.instance.includes('://')) {
    return /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(value.instance);
  }
  try {
    const parsed = new URL(value.instance);
    const plainHttpHost = isPresentationLoopbackHost(parsed.hostname) || isPrivateNetworkHost(parsed.hostname);
    return parsed.origin === value.instance && !parsed.username && !parsed.password
      && ['', '/'].includes(parsed.pathname) && !parsed.search && !parsed.hash
      && (parsed.protocol === 'https:' || parsed.protocol === 'http:' && plainHttpHost);
  } catch { return false; }
};
const keys = (value: unknown, required: string[], optional: string[] = []): value is object => plain(value)
  && required.every((key) => Object.hasOwn(value, key))
  && Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
const safeEndpointPath = (pathname: string) => {
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { return false; }
  const normalized = decoded.replace(/^\/+|\/+$/g, '');
  return Boolean(normalized && !/[\0\r\n]/.test(normalized)
    && !normalized.split('/').some((part) => !part || part === '.' || part === '..'));
};
const safeDisplayUrl = (value: unknown): value is string => {
  if (!text(value) || value.trim() !== value || value.length > 4096 || /[\0\r\n]/.test(value)) return false;
  if (!value.includes('://')) {
    const match = value.match(/^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?:([^\s:\\]+)$/);
    return Boolean(match && match[1] !== undefined && !/[?#]/.test(value) && !match[1].startsWith('-')
      && safeEndpointPath(`/${match[1]}`));
  }
  try {
    const parsed = new URL(value);
    return ['http:', 'https:', 'ssh:'].includes(parsed.protocol) && Boolean(parsed.hostname)
      && (!parsed.username || parsed.protocol === 'ssh:') && !parsed.password && !parsed.search && !parsed.hash
      && safeEndpointPath(parsed.pathname);
  } catch {
    return false;
  }
};
export const isSafeRepositoryEndpoint = (value: unknown): value is SourceControlRepositoryEndpoint => keys(value, ['displayUrl', 'fingerprint'])
  && 'displayUrl' in value && 'fingerprint' in value
  && safeDisplayUrl(value.displayUrl)
  && text(value.fingerprint)
  && value.fingerprint.length <= 128
  && /^[A-Za-z0-9_-]+$/.test(value.fingerprint);
const credentialMatches = (entry: SourceControlRepositoryBinding['remotes'][number] | SourceControlRepositoryBinding['auxiliary'][number]) => ['managed', 'system', 'anonymous'].includes(entry.mode)
  && (entry.mode === 'managed' ? text(entry.credentialId) : !Object.hasOwn(entry, 'credentialId'));
const credentialPresentation = (value: SourceControlManagedCredentialPresentation) => plain(value) && Object.hasOwn(value, 'status') && (value.status === 'unavailable'
  && keys(value, ['status']) || value.status === 'available' && (
    keys(value, ['status', 'transport', 'fingerprint']) && value.transport === 'ssh'
      && /^SHA256:[A-Za-z0-9+/]{43}=?$/.test(value.fingerprint)
    || keys(value, ['status', 'transport', 'provider', 'instance', 'source', 'username', 'providerUserId'])
      && value.transport === 'https' && isProviderId(value.provider)
      && ['oauth', 'pat', 'cli'].includes(value.source) && safePresentationText(value.instance, 2048)
      && isProviderUsername(value.username) && safePresentationText(value.providerUserId)
      && normalizedPresentationInstance(value) && isProviderUserId(value.provider, value.instance, value.providerUserId)
  ));
const unique = <Entry>(entries: Entry[], key: (entry: Entry) => string) => new Set(entries.map(key)).size === entries.length;
const invalid = () => Object.assign(new Error('Source control binding storage is invalid'), { code: 'INVALID_SOURCE_CONTROL_BINDINGS' });

function assertBinding(value: SourceControlRepositoryBinding): void {
  if (!keys(value, ['repositoryId', 'revision', 'state', 'configRevision', 'providers', 'remotes'], ['auxiliary'])
    || !text(value.repositoryId) || !Number.isSafeInteger(value.revision) || value.revision < 1
    || !text(value.configRevision) || !['bound', 'needs-attention'].includes(value.state)
    || !Array.isArray(value.providers) || !Array.isArray(value.remotes)
    || !Array.isArray(value.auxiliary)) throw invalid();
  for (const entry of value.providers) {
    if (!keys(entry, ['provider', 'instance', 'accountId', 'primaryRemote', 'readiness', 'endpoint'], ['repository'])
      || !isProviderId(entry.provider) || !text(entry.instance) || !text(entry.accountId) || !text(entry.primaryRemote)
      || entry.repository !== undefined && (!keys(entry.repository, ['owner', 'name']) || !text(entry.repository.owner) || !text(entry.repository.name))
      || !['ready', 'confirmation-required', 'account-unavailable', 'config-changed'].includes(entry.readiness)
      || !(entry.endpoint === null && entry.readiness !== 'ready' || isSafeRepositoryEndpoint(entry.endpoint))) throw invalid();
  }
  for (const entry of value.remotes) {
    if (!keys(entry, ['name', 'fetch', 'push', 'mode', 'readiness'], [
      'credentialId', 'inherited', ...(entry.mode === 'managed' ? ['presentation'] : []),
    ])
      || !text(entry.name) || !isSafeRepositoryEndpoint(entry.fetch) || !isSafeRepositoryEndpoint(entry.push) || !credentialMatches(entry)
      || 'presentation' in entry && entry.presentation !== undefined && !credentialPresentation(entry.presentation)
      || entry.inherited !== undefined && (entry.inherited !== true || entry.readiness !== 'ready')
      || entry.mode === 'anonymous' && !entry.fetch.displayUrl.startsWith('https://')
      || !['ready', 'confirmation-required', 'config-changed'].includes(entry.readiness)) throw invalid();
  }
  for (const entry of value.auxiliary ?? []) {
    if (!keys(entry, ['kind', 'endpoint', 'mode', 'readiness'], ['credentialId'])
      || !['submodule', 'lfs'].includes(entry.kind) || !isSafeRepositoryEndpoint(entry.endpoint) || !credentialMatches(entry)
      || entry.mode === 'anonymous' && !entry.endpoint.displayUrl.startsWith('https://')
      || !['ready', 'confirmation-required'].includes(entry.readiness)) throw invalid();
  }
  if ((value.auxiliary?.length ?? 0) > 256 || !unique(value.remotes, (entry) => entry.name)
    || !unique(value.providers, (entry) => `${entry.provider}\0${entry.instance}\0${entry.primaryRemote}`)
    || !unique(value.auxiliary ?? [], (entry) => `${entry.kind}\0${entry.endpoint.fingerprint}`)) throw invalid();
}

export const parseBindingResponse = (value: SourceControlRepositoryBinding): SourceControlRepositoryBinding => {
  assertBinding(value);
  return structuredClone(value);
};

export const resolveBindingReadiness = (binding: SourceControlRepositoryBinding, repository: SourceControlRepositoryContext): SourceControlRepositoryBinding => {
  const remotes = new Map(repository.remotes.map((entry) => [entry.name, entry]));
  const providers = binding.providers.map((entry): SourceControlRepositoryBinding['providers'][number] => entry.readiness === 'ready'
    && entry.endpoint?.fingerprint !== remotes.get(entry.primaryRemote)?.fetch.fingerprint
    ? { ...entry, readiness: 'config-changed' } : entry);
  const remotesNow = binding.remotes.map((entry): SourceControlRepositoryBinding['remotes'][number] => {
    const current = remotes.get(entry.name);
    return entry.readiness === 'ready' && (!current || entry.fetch.fingerprint !== current.fetch.fingerprint
      || entry.push.fingerprint !== current.push.fingerprint) ? { ...entry, readiness: 'config-changed' } : entry;
  });
  const settled = [...providers, ...remotesNow, ...binding.auxiliary].every((entry) => entry.readiness === 'ready');
  return { ...binding, providers, remotes: remotesNow, state: settled ? 'bound' : 'needs-attention' };
};
