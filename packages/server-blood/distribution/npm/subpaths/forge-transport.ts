import { binding } from './native.js';
import { descriptorFor, inherit, intent, normalize, point, publicRepository, stale, type Authority, type Remote, type Service } from './forge-authority.js';
import { hasExactKeys, isPlainObject, isString } from './lib/shared/guards.js';
import { createHttpsCredentialReference, endpointIsInstanceOrigin, normalizeGitRemoteEndpoint } from './lib/git/credential-resolver.js';
import { bindingInputError, readContextError, requiredString } from './lib/source-control/binding-input.js';
import { bindingSummary, isSafeRepositoryEndpoint, resolveBindingReadiness, type BindingDraft } from './lib/source-control/binding-contract.js';
import { sourceControlProviderDescriptors as descriptors } from './lib/source-control/provider-descriptors.js';
import { carriedOverAuxiliaryGrant, credentialServesEndpoint, savedAuxiliaryGrant } from './lib/source-control/saved-auxiliary-grant.js';
import { fingerprintRemoteUrl } from './lib/source-control/url-redaction.js';
import type { AuxiliaryContextInput, BindingIntent, BindingRead, BindingServiceOptions, BindingTransportAccount, PresentedBinding,
  RepositoryIdentity, TransportAuthority, TransportContextInput } from './lib/source-control/binding-service-contracts.js';
import type { AccountIdentity } from './lib/source-control/provider-contract.js';

const transportError = (message: string) => readContextError('INVALID_GIT_TRANSPORT_CONTEXT', message, 400);
const unsupported = (message: string) => readContextError('RUNTIME_UNSUPPORTED', message, 501);
const matches = binding<(input: BindingIntent, remote: Remote | undefined, auxiliary: boolean) => boolean>('forges.bindingMatch');
const credential = binding<(reference: AccountIdentity, account: BindingTransportAccount | null | undefined,
  create: typeof createHttpsCredentialReference) => string>('forges.bindingCredential');
const transport = binding<(input: TransportContextInput & { transportRevision: string }, current: BindingRead, remote: Remote | undefined,
  bound: BindingDraft['remotes'][number] | null, normalize: typeof normalizeGitRemoteEndpoint) => Readonly<TransportAuthority>>('forges.transportAuthority');
const protocol = (url?: string) => normalizeGitRemoteEndpoint(url).protocol;
function inheritedAuxiliary(record: PresentedBinding | null, name: string | undefined, url: string) {
  const system = { mode: 'system', readiness: 'ready' } as const;
  if (!record) return system;
  const parent = name ? record.remotes.find(row => row.name === name) : null;
  if (!parent || parent.readiness !== 'ready') return null;
  if (parent.mode === 'system') return system;
  try {
    const { host } = normalizeGitRemoteEndpoint(url);
    if (!host || host !== normalizeGitRemoteEndpoint(parent.fetch.displayUrl).host) return null;
  } catch { return null; }
  if (parent.mode === 'managed' && (!parent.credentialId || !credentialServesEndpoint(parent.credentialId, url))) return null;
  return parent;
}
const common = (input: TransportContextInput | AuxiliaryContextInput) => ({
  directory: requiredString(input.directory, 'directory', transportError),
  repositoryId: requiredString(input.repositoryId, 'repositoryId', transportError),
  configRevision: requiredString(input.configRevision, 'configRevision', transportError),
});
const revision = (input: TransportContextInput | AuxiliaryContextInput) => {
  if (!Number.isInteger(input.bindingRevision) || input.bindingRevision < 0) throw transportError('bindingRevision is required');
  return input.bindingRevision;
};
const check = (current: BindingRead, value: number, message: string) => {
  if (current.revision !== value || (current.binding && current.binding.revision !== value)) throw stale(message, current);
};
const unchanged = (context: RepositoryIdentity, input: BindingIntent) =>
  context.repositoryId === input.expectedRepositoryId && context.configRevision === input.expectedConfigRevision;
const modeOf = (input: BindingIntent) => input.transport === 'system' || input.transport === 'anonymous' ? input.transport : 'managed';

export function bindingTransport(options: BindingServiceOptions, { resolve, read }: Authority): Pick<Service,
  'validateGitTransportContext' | 'validateGitAuxiliaryContext' | 'configureAuxiliaryBinding' | 'configureTransportBinding' | 'removeTransportBinding'> {
  const { store, readTransportAccount, validateManagedSshCredential, resolveCheckoutAuxiliary: discover } = options;
  const validateGitTransportContext: Service['validateGitTransportContext'] = async input => {
    if (!isPlainObject(input) || !hasExactKeys(input, ['directory', 'repositoryId', 'bindingRevision', 'configRevision', 'remote', 'endpointKind'])) {
      throw transportError('Git transport context is invalid');
    }
    const fields = common(input);
    const remote = requiredString(input.remote, 'remote', transportError);
    const { endpointKind } = input;
    if (endpointKind !== 'fetch' && endpointKind !== 'push') throw transportError('endpointKind is invalid');
    const bindingRevision = revision(input);
    const context = await resolve(fields.directory, true);
    const transportRevision = requiredString(context.transportRevision, 'transportRevision', transportError);
    const current = await read(context);
    if (context.repositoryId !== fields.repositoryId) throw stale('Git transport repository changed', current);
    check(current, bindingRevision, 'Git transport binding changed');
    if (context.configRevision !== fields.configRevision) throw stale('Git transport repository remotes changed', current);
    const resolved = context.remotes.find(row => row.name === remote);
    const grant = current.binding?.remotes.find(row => row.name === remote) ?? (resolved ? inherit(current.binding, resolved) : null);
    return transport({ ...fields, bindingRevision, transportRevision, remote, endpointKind }, current, resolved, grant, normalizeGitRemoteEndpoint);
  };
  const validateGitAuxiliaryContext: Service['validateGitAuxiliaryContext'] = async input => {
    if (!isPlainObject(input) || !hasExactKeys(input, ['directory', 'repositoryId', 'bindingRevision', 'configRevision', 'kind', 'rawEndpoint'],
      ['parentRemote', 'derivedFromRemote']) || !['submodule', 'lfs'].includes(input.kind)) throw transportError('Git auxiliary transport context is invalid');
    const { directory, repositoryId, configRevision } = common(input);
    const endpoint = requiredString(input.rawEndpoint, 'rawEndpoint', transportError);
    const bindingRevision = revision(input);
    const context = await resolve(directory, true);
    const current = await read(context);
    if (context.repositoryId !== repositoryId || context.configRevision !== configRevision) throw stale('Git auxiliary repository authority changed', current);
    check(current, bindingRevision, 'Git auxiliary binding changed');
    const endpointFingerprint = fingerprintRemoteUrl(endpoint);
    const saved = savedAuxiliaryGrant(current.binding?.auxiliary ?? [], input.kind, endpoint,
      isString(input.derivedFromRemote) ? input.derivedFromRemote : undefined);
    const grant = saved === undefined ? inheritedAuxiliary(current.binding, input.parentRemote, endpoint) : saved;
    if (grant?.readiness !== 'ready') throw readContextError('GIT_AUXILIARY_AUTHORIZATION_REQUIRED', 'Git auxiliary endpoint authorization is required', 409);
    const result = { directory, repositoryId, bindingRevision, configRevision,
      transportRevision: requiredString(context.transportRevision, 'transportRevision', transportError),
      kind: input.kind, endpoint, endpointFingerprint, transportMode: grant.mode };
    if ('credentialId' in grant && grant.credentialId) Object.assign(result, { credentialId: grant.credentialId });
    return Object.freeze(result);
  };
  const select = async (input: BindingIntent, endpoints: Array<string | undefined>, aux: boolean) => {
    const first = aux || input.transport === 'anonymous' ? protocol(endpoints[0]) : null;
    if (input.transport === 'anonymous' && first !== 'https') throw unsupported(`Anonymous ${aux ? 'auxiliary' : 'Git'} transport requires HTTPS`);
    if (input.transport === 'ssh') {
      if (aux ? first !== 'ssh' : endpoints.some(url => protocol(url) !== 'ssh')) {
        throw bindingInputError(`Managed SSH credentials require ${aux ? 'an SSH endpoint' : 'SSH endpoints'}`);
      }
      if (!(validateManagedSshCredential instanceof Function)) throw unsupported('Managed SSH inventory is unavailable');
      const id = requiredString(input.sshCredentialId, 'SSH credential reference');
      try { await validateManagedSshCredential(id); }
      catch { throw bindingInputError('Selected managed SSH credential is unavailable'); }
      return id;
    }
    if (input.transport !== 'https') return undefined;
    if (aux && first !== 'http' && first !== 'https') throw bindingInputError('Managed HTTPS credentials require an HTTPS endpoint');
    const account = input.credentialAccount;
    if (!account || !isPlainObject(account) || !hasExactKeys(account, ['provider', 'instance', 'accountId']) ||
      !isString(account.provider) || !descriptors.has(account.provider)) throw bindingInputError('Credential account is invalid');
    const reference = { provider: account.provider, instance: normalize(account.provider, account.instance),
      accountId: requiredString(account.accountId, 'credential accountId') };
    if (reference.accountId !== account.accountId) throw bindingInputError('Credential account is invalid');
    const descriptor = descriptorFor(account.provider);
    const origin = descriptor.instance.origin(reference.instance);
    for (const url of endpoints) {
      let endpoint;
      try { endpoint = normalizeGitRemoteEndpoint(url); }
      catch { throw bindingInputError('Managed HTTPS endpoint is invalid'); }
      if (!endpointIsInstanceOrigin(descriptor, origin, endpoint)) throw bindingInputError('Credential account does not match the HTTPS endpoint');
    }
    return credential(reference, await readTransportAccount?.(reference), createHttpsCredentialReference);
  };
  const save = async (context: RepositoryIdentity, input: BindingIntent, draft: BindingDraft) => {
    const record = await store.compareAndSwap(context.repositoryId, input.expectedRevision, draft);
    return { repository: publicRepository(context), ...record, binding: resolveBindingReadiness(record.binding, context) };
  };
  const edit = async (input: BindingIntent, remove: boolean) => {
    const context = await resolve(input.directory, true);
    const current = await read(context);
    const message = `Repository transport authority changed. Reload before ${remove ? 'removing it' : 'editing'}.`;
    const remote = context.remotes.find(row => row.name === input.remote);
    if (!unchanged(context, input) || current.revision !== input.expectedRevision || !remote || !matches(input, remote, false)) throw stale(message, current);
    const record = current.binding;
    const remotes: BindingDraft['remotes'] = [...(record?.remotes ?? [])];
    const index = remotes.findIndex(row => row.name === input.remote);
    if (remove) {
      if (!matches(input, remotes[index], false)) throw stale(message, current);
      remotes.splice(index, 1);
    } else {
      const id = await select(input, [remote.fetch.rawUrl, remote.push.rawUrl], false);
      const selected: BindingDraft['remotes'][number] = { name: remote.name, fetch: point(remote.fetch), push: point(remote.push),
        mode: modeOf(input), readiness: 'ready' };
      if (id) selected.credentialId = id;
      remotes[index < 0 ? remotes.length : index] = selected;
    }
    const latest = await resolve(input.directory, true);
    if (!unchanged(latest, input) || !matches(input, latest.remotes.find(row => row.name === input.remote), false)) throw stale(message, await read(latest));
    const draft: BindingDraft = { ...(record ?? { providers: [], auxiliary: [], state: 'bound' }), configRevision: context.configRevision, remotes };
    if (remove) draft.state = bindingSummary(draft);
    return save(context, input, draft);
  };
  const configureAuxiliaryBinding: Service['configureAuxiliaryBinding'] = async value => {
    const input = intent(value, 'auxiliary', discover instanceof Function);
    if (!discover) throw bindingInputError('Git auxiliary binding intent is invalid');
    const context = await resolve(input.directory, true);
    const current = await read(context);
    const message = 'Repository auxiliary authority changed. Reload before editing.';
    const { directory, parentRemote, path, kind } = input;
    const parent = (repo: RepositoryIdentity) => matches(input, repo.remotes.find(row => row.name === parentRemote), true);
    if (!unchanged(context, input) || current.revision !== input.expectedRevision || !current.binding || !parent(context)) throw stale(message, current);
    const authority = await validateGitTransportContext({ directory, repositoryId: input.expectedRepositoryId,
      configRevision: input.expectedConfigRevision, bindingRevision: input.expectedRevision, remote: parentRemote, endpointKind: 'fetch' });
    const lookup = () => discover({ directory, parentEndpoint: authority.endpoint, parentRemoteName: parentRemote, kind, path });
    const item = await lookup();
    if (!item || item.kind !== kind || item.path !== path || item.endpoint?.fingerprint !== input.expectedEndpointFingerprint ||
      !isSafeRepositoryEndpoint(item.endpoint)) throw stale(message, current);
    const auxiliary: BindingDraft['auxiliary'] = [...current.binding.auxiliary];
    let index = auxiliary.findIndex(row => row.kind === kind && row.endpoint.fingerprint === item.endpoint.fingerprint);
    if (index < 0 && item.rawEndpoint) {
      const grant = carriedOverAuxiliaryGrant(auxiliary, kind, item.rawEndpoint, item.derivedFromRemote);
      if (grant) index = auxiliary.indexOf(grant);
    }
    if (input.operation === 'remove') {
      if (index < 0) throw stale(message, current);
      auxiliary.splice(index, 1);
    } else {
      const id = await select(input, [item.endpoint.displayUrl], true);
      const row: BindingDraft['auxiliary'][number] = { kind, endpoint: item.endpoint, mode: modeOf(input), readiness: 'ready' };
      if (id) row.credentialId = id;
      auxiliary[index < 0 ? auxiliary.length : index] = row;
    }
    const latest = await resolve(directory, true);
    if (!unchanged(latest, input) || !parent(latest)) throw stale(message, await read(latest));
    const again = await lookup();
    if (!again || again.kind !== kind || again.path !== path || again.endpoint?.fingerprint !== item.endpoint.fingerprint ||
      again.endpoint.displayUrl !== item.endpoint.displayUrl) throw stale(message, await read(latest));
    const draft = { ...current.binding, auxiliary };
    return save(context, input, { ...draft, state: bindingSummary(draft) });
  };
  return { validateGitTransportContext, validateGitAuxiliaryContext, configureAuxiliaryBinding,
    async configureTransportBinding(value) { return edit(intent(value, 'configure'), false); },
    async removeTransportBinding(value) { return edit(intent(value, 'remove'), true); } };
}
