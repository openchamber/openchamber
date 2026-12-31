import { binding } from '../../native.js';
import { accountField, bindingAuthority, intent, normalize, publicRepository, stale, type Create, type Remote } from '../../forge-authority.js';
import { bindingTransport } from '../../forge-transport.js';
import { normalizeGitRemoteEndpoint, parseGitCredentialReference } from '../git/credential-resolver.js';
import { hasExactKeys, isPlainObject } from '../shared/guards.js';
import { bindingSummary, isSafeRepositoryEndpoint, resolveBindingReadiness, type BindingDraft } from './binding-contract.js';
import { bindingInputError, requiredString, readContextError } from './binding-input.js';
import { sourceControlProviderDescriptors as descriptors } from './provider-descriptors.js';
import { isProviderId } from './provider-id.js';
import { fingerprintRemoteUrl, redactRemoteUrl } from './url-redaction.js';
import type { AccountIdentityRequest, AuxiliaryBindingInput, BindingIntent, CloneBindingInput, RemoteBindingInput } from './binding-service-contracts.js';
export { hostOf } from '../../forge-authority.js';

const remotesOf = binding<(value: RemoteBindingInput[], list: Remote[], parse: typeof normalizeGitRemoteEndpoint) =>
  BindingDraft['remotes']>('forges.remoteBindings');
const auxiliaryOf = binding<(value: AuxiliaryBindingInput[] | undefined, safe: typeof isSafeRepositoryEndpoint,
  parse: typeof normalizeGitRemoteEndpoint) => BindingDraft['auxiliary']>('forges.auxiliaryBindings');
const auxiliary = (input?: AuxiliaryBindingInput[]) => auxiliaryOf(input, isSafeRepositoryEndpoint, normalizeGitRemoteEndpoint);
const providerName = (identity: AccountIdentityRequest) => {
  if (!isPlainObject(identity)) throw bindingInputError('account identity is required');
  const provider = requiredString(identity.provider, 'provider');
  if (!isProviderId(provider)) throw bindingInputError('provider is unsupported');
  return provider;
};
const key = (provider: string, instance: string) => descriptors.has(provider) ? normalize(provider, instance) : requiredString(instance, 'instance');
function providerIndex(target: BindingIntent['target'], providers: BindingDraft['providers']) {
  if (!isPlainObject(target) || !hasExactKeys(target, ['provider', 'instance', 'accountId', 'primaryRemote'])) {
    throw bindingInputError('Provider binding target is invalid');
  }
  const provider = providerName(target);
  const instance = key(provider, target.instance);
  const id = accountField(provider, target.accountId, 'accountId');
  const remote = requiredString(target.primaryRemote, 'primaryRemote');
  return providers.findIndex(row => row.provider === provider && key(row.provider, row.instance) === instance &&
    row.accountId === id && row.primaryRemote === remote);
}
function checkClone({ transportMode: mode, approvedEndpoint: url, credentialId, unverifiedConfirmed: confirmed }: CloneBindingInput) {
  if (!['anonymous', 'managed', 'system'].includes(mode) ||
    (mode === 'anonymous' && (credentialId !== undefined || confirmed !== undefined || normalizeGitRemoteEndpoint(url).protocol !== 'https')) ||
    (mode === 'system' && (confirmed !== true || credentialId !== undefined)) || (mode === 'managed' && !credentialId)) {
    throw bindingInputError('Clone transport authority is invalid');
  }
  if (mode !== 'managed') return;
  try {
    const { protocol } = normalizeGitRemoteEndpoint(url);
    if (confirmed === undefined && parseGitCredentialReference(credentialId).transport === (protocol === 'http' ? 'https' : protocol)) return;
  } catch { throw bindingInputError('Clone credential protocol does not match'); }
  throw bindingInputError('Clone credential protocol does not match');
}
export const createBindingService: Create = options => {
  const { store } = options;
  const authority = bindingAuthority(options);
  const { resolve, read, providers, get, present, resolveContext, validateReadContext, validateMutationContext } = authority;
  const { validateGitTransportContext, validateGitAuxiliaryContext, configureTransportBinding, removeTransportBinding,
    configureAuxiliaryBinding } = bindingTransport(options, authority);
  const replace = async (input: BindingIntent, reset: boolean) => {
    const { directory, expectedRepositoryId, expectedConfigRevision, expectedRevision, binding } = input;
    const context = await resolve(directory);
    const current = await read(context);
    const conflict = () => stale(`Repository binding authority changed. Reload before ${reset ? 'resetting' : 'replacing'} it.`, current);
    const id = requiredString(expectedRepositoryId, 'expectedRepositoryId');
    const config = requiredString(expectedConfigRevision, 'expectedConfigRevision');
    if (id !== expectedRepositoryId || config !== expectedConfigRevision || id !== context.repositoryId || config !== context.configRevision ||
      current.revision !== expectedRevision || (reset && !current.binding)) throw conflict();
    let draft: BindingDraft | null = null;
    if (!reset) {
      if (binding.state !== 'bound' && binding.state !== 'needs-attention') throw bindingInputError('binding state is invalid');
      draft = { providers: await providers(binding.providers, context.remotes),
        remotes: remotesOf(binding.remotes, context.remotes, normalizeGitRemoteEndpoint),
        auxiliary: auxiliary(binding.auxiliary), state: binding.state, configRevision: config };
    }
    const latest = await resolve(directory);
    if (latest.repositoryId !== id || latest.configRevision !== config) throw conflict();
    return { context, expectedRevision, draft };
  };
  return {
    resolveContext, get, present, validateReadContext, validateMutationContext, validateGitTransportContext, validateGitAuxiliaryContext,
    async bindClonedRepository(input) {
      checkClone(input);
      const { directory, approvedEndpoint, transportMode, credentialId, auxiliaryGrants = [], providerAccount } = input;
      const context = await resolve(directory, true);
      const origin = context.remotes.find(row => row.name === 'origin');
      const fingerprint = fingerprintRemoteUrl(approvedEndpoint);
      if (!origin || [origin.fetch, origin.push].some(row => row.rawUrl !== approvedEndpoint || row.fingerprint !== fingerprint)) {
        throw bindingInputError('Cloned endpoints differ from the approved endpoint');
      }
      const endpoint = { displayUrl: redactRemoteUrl(approvedEndpoint), fingerprint };
      const remote = { name: 'origin', fetch: endpoint, push: endpoint };
      const selected: BindingDraft['remotes'][number] = { ...remote, mode: transportMode, readiness: 'ready' };
      if (credentialId) selected.credentialId = credentialId;
      const grants = auxiliary(auxiliaryGrants.map(row => {
        const grant: AuxiliaryBindingInput = { kind: row.kind, endpoint: row.endpoint, mode: row.transportMode };
        if (row.credentialId) grant.credentialId = row.credentialId;
        if (row.transportMode === 'system') grant.unverifiedConfirmed = row.unverifiedConfirmed;
        return grant;
      }));
      const entries = providerAccount ? await providers([{ ...providerAccount, primaryRemote: 'origin' }], [remote]) : [];
      const draft = { providers: entries, remotes: [selected], auxiliary: grants };
      return store.compareAndSwap(context.repositoryId, 0, { configRevision: context.configRevision, ...draft, state: bindingSummary(draft) });
    },
    configureTransportBinding, removeTransportBinding, configureAuxiliaryBinding,
    async mutateProvider(value) {
      const input = intent(value, 'provider');
      const { expectedRepositoryId, expectedRevision, directory, operation } = input;
      const context = await resolve(directory);
      if (context.repositoryId !== expectedRepositoryId) throw readContextError('SOURCE_CONTROL_BINDING_REPOSITORY_MISMATCH',
        'Repository identity changed. Reload the repository before editing its provider binding.', 409);
      const current = await read(context);
      if (current.revision !== expectedRevision) throw stale('Source control repository binding changed. Reload before editing.', current);
      const list = [...(current.binding?.providers ?? [])];
      const index = operation === 'add' ? -1 : providerIndex(input.target, list);
      if (operation !== 'add' && index < 0) throw stale('The edited provider association changed. Reload before editing.', current);
      if (operation === 'remove') list.splice(index, 1);
      else {
        const row = input.provider;
        if (!isPlainObject(row) || !hasExactKeys(row, ['provider', 'instance', 'accountId', 'primaryRemote'], ['repository']) ||
          (row.repository !== undefined && (!isPlainObject(row.repository) || !hasExactKeys(row.repository, ['owner', 'name'])))) {
          throw bindingInputError('Provider binding is invalid');
        }
        const [next] = await providers([row], context.remotes, list[index]);
        if (!next) throw bindingInputError('Provider binding is invalid');
        if (list.some((item, i) => i !== index && item.provider === next.provider && normalize(item.provider, item.instance) === next.instance &&
          item.primaryRemote === next.primaryRemote)) throw stale('A provider association already exists for this remote. Edit that association instead.', current);
        list[index < 0 ? list.length : index] = next;
      }
      const latest = await resolve(directory);
      if (latest.repositoryId !== context.repositoryId || latest.configRevision !== context.configRevision) {
        throw stale('Repository provider authority changed. Reload before editing.', current);
      }
      const draft: BindingDraft = current.binding ? resolveBindingReadiness({ ...current.binding, providers: list }, context)
        : { remotes: [], auxiliary: [], state: 'bound', configRevision: context.configRevision, providers: list };
      const record = await store.compareAndSwap(context.repositoryId, expectedRevision, draft);
      return { repository: publicRepository(context), ...record, binding: resolveBindingReadiness(record.binding, context) };
    },
    async set(value) {
      const { context, expectedRevision, draft } = await replace(intent(value, 'set'), false);
      if (!draft) throw bindingInputError('binding is required');
      const record = await store.compareAndSwap(context.repositoryId, expectedRevision, draft);
      return { repository: publicRepository(context), ...record };
    },
    async resetRepositoryBinding(value) {
      const { context, expectedRevision } = await replace(intent(value, 'reset'), true);
      const record = await store.compareAndSwap(context.repositoryId, expectedRevision, null);
      return { repository: publicRepository(context), ...record };
    },
    async accountConnected(item) {
      const provider = providerName(item);
      if (!descriptors.has(provider) || !(store.adoptAccount instanceof Function)) return [];
      return store.adoptAccount({ provider, instance: normalize(provider, item.instance), accountId: accountField(provider, item.accountId, 'accountId'),
        credentialRevision: item.credentialRevision, providerUserId: accountField(provider, item.providerUserId, 'providerUserId') });
    },
    async accountUnavailable(item) {
      const provider = providerName(item);
      if (!descriptors.has(provider)) return [];
      return store.reconcileAccount({ provider, instance: normalize(provider, item.instance), accountId: accountField(provider, item.accountId, 'accountId') });
    },
  };
};
