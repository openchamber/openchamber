import { binding } from './native.js';
import { hasExactKeys, isPlainObject, isString } from './lib/shared/guards.js';
import { normalizeGitRemoteEndpoint, parseGitCredentialReference } from './lib/git/credential-resolver.js';
import { scpRemoteReaches, sshHostNameOf, sshHostReaches, sshUserOf, withSshHostNames } from './lib/git/ssh-host-alias.js';
import { isSafeRepositoryEndpoint, resolveBindingReadiness, type BindingDraft } from './lib/source-control/binding-contract.js';
import { bindingInputError, mutationContextError, readContextError, requiredString } from './lib/source-control/binding-input.js';
import { normalizeSourceControlProviderInstance } from './lib/source-control/provider-instance.js';
import { sourceControlProviderDescriptors as descriptors } from './lib/source-control/provider-descriptors.js';
import { isExtensionProviderId, isProviderId, isProviderUsername } from './lib/source-control/provider-id.js';
import { allowsTopLevelProjects, splitProjectPath } from './lib/source-control/project-path.js';
import { resolvePrivateRepositoryIdentity } from './lib/source-control/repository-identity.js';
import { parseSshUrl } from './lib/source-control/ssh-url.js';
import type { BindingRead, BindingServiceOptions, RepositoryIdentity, PlannedRemote, PresentedBinding, BindingMutationTarget,
  BindingTransportAccount, ProviderBindingInput, BindingIntentRequest, BindingIntent } from './lib/source-control/binding-service-contracts.js';
import type { SourceControlRepositoryEndpoint as Point, SourceControlManagedCredentialPresentation as Presentation } from './lib/source-control/binding-types.js';
import type { ReadContextRequest } from './lib/source-control/provider-contract.js';

type API = typeof import('../contracts/lib/source-control/binding-service.js');
export type Create = API['createBindingService'];
export type Service = ReturnType<Create>;
export type Remote = RepositoryIdentity['remotes'][number];
type Association = BindingDraft['providers'][number];
type Ref = ReturnType<typeof parseGitCredentialReference>;
type SSH = Awaited<ReturnType<NonNullable<BindingServiceOptions['readManagedSshCredentialPresentation']>>>;
type Detail = Parameters<typeof requiredString>[0];
type Current = Omit<BindingRead, 'binding'> & { binding: ReturnType<typeof resolveBindingReadiness> | null };
export const hostOf = binding<API['hostOf']>('forges.hostOf');
export const intent = binding<(input: BindingIntentRequest | Parameters<Service['set']>[0], action: string, discover?: boolean) => BindingIntent>('forges.bindingIntent');
const compact = binding<(value: RepositoryIdentity, safe: typeof isSafeRepositoryEndpoint) => Awaited<ReturnType<Service['resolveContext']>>>('forges.publicRepository');
export const publicRepository = (value: RepositoryIdentity) => compact(value, isSafeRepositoryEndpoint);
const target = binding<(value: Detail, top: boolean) => BindingMutationTarget>('forges.bindingTarget');
const presentation = binding<(reference: Ref, value: BindingTransportAccount | SSH | undefined, instance?: string,
  extension?: typeof isExtensionProviderId, username?: typeof isProviderUsername) => Presentation>('forges.bindingPresentation');
const authority = (url: string) => {
  try {
    const { protocol, host, port } = normalizeGitRemoteEndpoint(url);
    return `${protocol}://${host}:${port}`;
  } catch { return null; }
};
const inherited = binding<(record: PresentedBinding | null, remote: Remote, origin: typeof authority) =>
  BindingDraft['remotes'][number] | null>('forges.inheritRemote');
export const inherit = (record: PresentedBinding | null, remote: Remote) => inherited(record, remote, authority);
export const stale = (message: string, current: BindingRead) => Object.assign(readContextError('SOURCE_CONTROL_BINDING_STALE', message, 409), { current });
export const point = ({ displayUrl, fingerprint }: Point) => ({ displayUrl, fingerprint });
export const normalize = (provider: string, input: Detail, error = bindingInputError) => {
  const instance = requiredString(input, 'instance', error);
  try { return normalizeSourceControlProviderInstance(provider, instance); }
  catch { throw error('instance is invalid'); }
};
export const accountField = (provider: string, value: Detail, name: string, error = bindingInputError) => {
  if (!isExtensionProviderId(provider)) return requiredString(value, name, error);
  if (!isString(value) || !value) throw error(`${name} is required`);
  return value;
};
export const descriptorFor = (provider: string) => {
  const descriptor = descriptors.get(provider);
  if (!descriptor) throw bindingInputError('provider is unavailable');
  return descriptor;
};
const mismatch = () => readContextError('SOURCE_CONTROL_BINDING_CONTEXT_MISMATCH', 'Source control repository binding context does not match', 409);
const invalidRead = (message: string) => readContextError('INVALID_SOURCE_CONTROL_READ_CONTEXT', message, 400);
const unavailable = (): Presentation => ({ status: 'unavailable' });
function matchesSsh(url: string, configured: ReturnType<typeof parseSshUrl>) {
  if (!configured) return false;
  try {
    const endpoint = normalizeGitRemoteEndpoint(url);
    return endpoint.protocol === 'ssh' && endpoint.host === configured.host && endpoint.port === configured.port;
  } catch { return false; }
}
export interface Authority extends Pick<Service, 'present' | 'validateReadContext' | 'validateMutationContext' | 'resolveContext' | 'get'> {
  resolve(directory: Detail, transport?: boolean, planned?: PlannedRemote): Promise<RepositoryIdentity>;
  read(context: RepositoryIdentity): Promise<Current>;
  providers(entries: ProviderBindingInput[], remotes: Remote[], previous?: Association): Promise<Association[]>;
}
export function bindingAuthority(options: BindingServiceOptions): Authority {
  const { store, resolveRepository, resolveTransportRepository = resolvePrivateRepositoryIdentity,
    sshHostName = sshHostNameOf, sshHostReaches: reaches = sshHostReaches, readProviderSshUrl,
    readTransportAccount, readManagedSshCredentialPresentation } = options;
  const resolve = async (directory: Detail, transport = false, planned?: PlannedRemote) => {
    const resolver = transport ? resolveTransportRepository : resolveRepository;
    const result = await resolver(requiredString(directory, 'directory'), planned);
    if (!result.supported) throw Object.assign(new Error('Directory is not a supported Git repository'),
      { code: 'UNSUPPORTED_SOURCE_CONTROL_REPOSITORY', reason: result.reason });
    return result;
  };
  const read = async (context: RepositoryIdentity): Promise<Current> => {
    const record = await store.read(context.repositoryId);
    return { repository: publicRepository(context), revision: record.revision,
      binding: record.binding ? resolveBindingReadiness(record.binding, context) : null };
  };
  const describe = async (id: string | undefined, deadline: number) => {
    if (!isString(id)) return unavailable();
    try {
      const ref = parseGitCredentialReference(id);
      if (ref.transport === 'ssh') return presentation(ref, await readManagedSshCredentialPresentation?.(id, deadline));
      if (ref.transport !== 'https' || ref.version !== 2 || !ref.providerUserId) return unavailable();
      const instance = normalize(ref.provider, ref.instance);
      const account = await readTransportAccount?.({ provider: ref.provider, instance, accountId: ref.credentialId, credentialRevision: ref.credentialRevision });
      return presentation(ref, account, instance, isExtensionProviderId, isProviderUsername);
    } catch { return unavailable(); }
  };
  const present: Service['present'] = async stored => {
    if (!stored.binding) return { ...stored, repository: await withSshHostNames(stored.repository, sshHostName) };
    const remotes = [...stored.binding.remotes];
    const names = new Set(remotes.map(row => row.name));
    for (const remote of stored.repository?.remotes ?? []) {
      if (names.has(remote.name)) continue;
      const grant = inherit(stored.binding, remote);
      if (grant) remotes.push(grant);
    }
    const ids = [...new Set(remotes.filter(row => row.mode === 'managed').map(row => row.credentialId))].slice(0, 256);
    const details = new Map<string | undefined, Presentation>();
    const deadline = Date.now() + 10000;
    for (let i = 0; i < ids.length; i += 8) {
      await Promise.all(ids.slice(i, i + 8).map(async id => details.set(id, await describe(id, deadline))));
    }
    return { ...stored, repository: await withSshHostNames(stored.repository, sshHostName),
      binding: { ...stored.binding, remotes: remotes.map(row => row.mode === 'managed'
        ? { ...row, presentation: details.get(row.credentialId) ?? unavailable() } : row) } };
  };
  const sshUrl = async (provider: Detail, instance: Detail) => {
    if (!(readProviderSshUrl instanceof Function)) return null;
    try { return await readProviderSshUrl({ provider, instance }); }
    catch { return null; }
  };
  const repository = async (provider: string, instance: string, endpoint: Point, ssh: string | null) => {
    if (!isSafeRepositoryEndpoint(endpoint)) throw bindingInputError('provider endpoint is invalid');
    let remote;
    try { remote = normalizeGitRemoteEndpoint(endpoint.displayUrl); }
    catch { throw bindingInputError('provider endpoint is invalid'); }
    const descriptor = descriptorFor(provider);
    const origin = descriptor.instance.origin(instance);
    const host = origin.hostname.toLowerCase();
    const port = Number(origin.port || (origin.protocol === 'http:' ? 80 : 443));
    const configured = parseSshUrl(ssh);
    const same = remote.host === host || (remote.protocol === 'ssh' &&
      ((!endpoint.displayUrl.includes('://') && await reaches(remote.host, host, sshUserOf(endpoint.displayUrl))) ||
        (configured && remote.host === configured.host && remote.port === configured.port)));
    if (!same || (remote.protocol !== 'ssh' && remote.port !== port)) throw bindingInputError('provider instance does not match the selected remote host');
    const path = descriptor.projectPathOfRemote instanceof Function
      ? descriptor.projectPathOfRemote({ protocol: remote.protocol, path: remote.path }) : remote.path.replace(/\.git$/i, '');
    const parts = isString(path) ? path.split('/') : [];
    if (parts.length < (allowsTopLevelProjects(descriptor) ? 1 : 2) || parts.some(part => !part)) throw bindingInputError('provider repository path is invalid');
    return splitProjectPath(path);
  };
  const providers = async (entries: ProviderBindingInput[], remotes: Remote[], previous?: Association) => {
    if (!Array.isArray(entries)) throw bindingInputError('providers must be an array');
    const urls = new Map<string, string | null>();
    const pairs = entries.map(({ provider, instance }) => {
      try { return { provider, instance: isString(provider) ? normalize(provider, instance) : instance }; }
      catch { return { provider, instance }; }
    });
    for (const { provider, instance } of pairs) {
      const key = `${provider}\0${instance}`;
      if (!urls.has(key)) urls.set(key, await sshUrl(provider, instance));
    }
    const items = await Promise.all(entries.map(async (entry): Promise<Association> => {
      if (!isPlainObject(entry) || !hasExactKeys(entry, ['provider', 'instance', 'accountId', 'primaryRemote'], ['repository'])) {
        throw bindingInputError('provider binding is invalid');
      }
      const provider = requiredString(entry.provider, 'provider');
      const descriptor = descriptorFor(provider);
      const primaryRemote = requiredString(entry.primaryRemote, 'primaryRemote');
      const remote = remotes.find(row => row.name === primaryRemote);
      if (!remote) throw bindingInputError(`remote ${primaryRemote} does not exist`);
      if (!remote.fetch) throw bindingInputError(`remote ${primaryRemote} does not have a fetch endpoint`);
      const instance = normalize(provider, entry.instance);
      const url = urls.get(`${provider}\0${instance}`) ?? null;
      let repo = await repository(provider, instance, remote.fetch, url);
      const result: Association = { provider, instance, accountId: accountField(provider, entry.accountId, 'accountId'),
        primaryRemote, readiness: 'ready', endpoint: point(remote.fetch) };
      if (entry.repository !== undefined) {
        if (!isPlainObject(entry.repository) || !hasExactKeys(entry.repository, ['owner', 'name'])) throw bindingInputError('provider repository is invalid');
        const owner = allowsTopLevelProjects(descriptor) && entry.repository.owner === '' ? '' : requiredString(entry.repository.owner, 'repository owner');
        const name = requiredString(entry.repository.name, 'repository name');
        if (repo.owner !== owner || repo.name !== name) throw bindingInputError('provider repository does not match the selected remote');
      }
      if (previous?.endpoint && previous.primaryRemote === primaryRemote) {
        result.endpoint = previous.endpoint;
        repo = await repository(provider, instance, previous.endpoint, url);
      }
      if (repo.owner) result.repository = repo;
      return result;
    }));
    if (new Set(items.map(item => `${item.provider}\0${item.instance}\0${item.primaryRemote}`)).size !== items.length) {
      throw bindingInputError('provider bindings must be unique');
    }
    return items;
  };
  const validate = async (input: ReadContextRequest, mutation: boolean) => {
    const error = mutation ? mutationContextError : invalidRead;
    const field = mutation ? mutationContextError : bindingInputError;
    if (!isPlainObject(input)) throw error('Source control read context is required');
    const directory = requiredString(input.directory, 'directory', field);
    const repositoryId = requiredString(input.repositoryId, 'repositoryId', field);
    const provider = requiredString(input.provider, 'provider', field);
    if (!isProviderId(provider)) throw error('Source control provider is invalid');
    if (!descriptors.has(provider)) throw readContextError('SOURCE_CONTROL_PROVIDER_UNAVAILABLE', 'Source control provider is unavailable', 422);
    const instance = normalize(provider, input.instance, field);
    const accountId = accountField(provider, input.accountId, 'accountId', field);
    const primaryRemote = requiredString(input.primaryRemote, 'primaryRemote', field);
    const bindingRevision = input.bindingRevision;
    if (!Number.isInteger(bindingRevision) || Number(bindingRevision) < 0) throw error('bindingRevision is required');
    const context = await resolve(directory);
    if (context.repositoryId !== repositoryId) throw readContextError('SOURCE_CONTROL_BINDING_REPOSITORY_MISMATCH',
      'Source control repository binding does not match this directory', 409);
    const current = await read(context);
    if (current.revision !== bindingRevision || (current.binding && current.binding.revision !== bindingRevision)) {
      throw stale('Source control repository binding changed', current);
    }
    const list = current.binding?.providers ?? [];
    const same = (item: Association) => item.provider === provider && normalize(provider, item.instance) === instance;
    const bound = list.find(item => same(item) && item.accountId === accountId && item.primaryRemote === primaryRemote);
    const remote = context.remotes.find(row => row.name === primaryRemote);
    if (!bound) {
      const occupied = list.some(item => item.readiness !== 'account-unavailable' && same(item));
      const host = hostOf(remote?.fetch.displayUrl);
      if ((!host || host !== hostOf(instance)) && remote && !await scpRemoteReaches(remote.fetch.displayUrl, hostOf(instance), reaches)) {
        if (!matchesSsh(remote.fetch.displayUrl, parseSshUrl(await sshUrl(provider, instance)))) throw mismatch();
      }
      if (occupied || !host) throw mismatch();
    } else {
      if (bound.readiness === 'config-changed') throw stale('Source control repository remote changed', current);
      if (bound.readiness !== 'ready') throw readContextError('SOURCE_CONTROL_BINDING_NEEDS_ATTENTION', 'Source control provider binding needs attention', 409);
      if (!remote) throw stale('Source control repository remote changed', current);
    }
    return { directory, repositoryId, provider, instance, accountId, bindingRevision, primaryRemote };
  };
  const validateMutationContext: Service['validateMutationContext'] = async input => {
    if (!isPlainObject(input)) throw mutationContextError('Source control read context is required');
    const context = await validate(input, true);
    const current = await read(await resolve(context.directory));
    if (current.binding?.remotes.some(row => row.readiness === 'config-changed')) throw stale('Source control repository remotes changed', current);
    return { ...context, idempotencyKey: requiredString(input.idempotencyKey, 'idempotencyKey', mutationContextError),
      target: target(input.target, allowsTopLevelProjects(descriptors.get(context.provider))) };
  };
  return { resolve, read, providers, present, validateMutationContext, validateReadContext: (input: ReadContextRequest) => validate(input, false),
    resolveContext: async (directory: Detail) => withSshHostNames(publicRepository(await resolve(directory)), sshHostName),
    get: async (directory: Detail, planned?: PlannedRemote) => present(await read(await resolve(directory, false, planned))) };
}
