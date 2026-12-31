import { join } from 'node:path';
import { missing, mountBindings, mountInstances } from '../../forge-binding-http.js';
import { fields } from '../../forge-http.js';
import { createGitIdentityProvisioning } from '../git/identity-provisioning.js';
import { createProfile, getProfiles, updateProfile } from '../git/identity-storage.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { hasProperties, isString } from '../shared/guards.js';
import { createBindingService } from './binding-service.js';
import { createBindingStore } from './binding-storage.js';
import { createSourceControlAuthStore } from './auth-storage.js';
import { createInstanceAliasStore } from './instance-aliases.js';
import { createMutationStore } from './mutation-storage.js';
import { createMutationExecutor } from './mutation-executor.js';
import { createSourceControlProviders, type AccountEventPayloads } from './provider-registry.js';
import { registerProviderRoutes } from './provider-routes.js';
import { resolveRepositoryIdentity } from './repository-identity.js';
import { createChangeRequestWorktreeSource, createReadContexts } from './change-request-worktree.js';
import { createLinkedReadContextValidator } from './linked-read-context.js';
import { redactSensitiveText } from './url-redaction.js';
import type { ConnectedAccount } from './provider-contract.js';
export type { SourceControlRouteOptions } from '../../../contracts/lib/source-control/routes.js';

type Register = typeof import('../../../contracts/lib/source-control/routes.js').registerSourceControlRoutes;
const warn = <Cause>(message: string, error: Cause) => console.warn(message, redactSensitiveText(fields(error).message));
export const registerSourceControlRoutes: Register = (app, options = {}) => {
  const configRoot = options.configRoot ?? openChamberDataDir();
  const file = (name: string) => ({ filePath: join(configRoot, `source-control-${name}.json`) });
  const providers = options.providers ?? createSourceControlProviders({
    authStore: createSourceControlAuthStore(file('auth')), configRoot,
    hostServices: { github: options.github ?? {}, gitlab: options.gitlab ?? {}, gitea: options.gitea ?? {},
      gerrit: options.gerrit ?? {}, forgejo: options.forgejo ?? {} },
  });
  const service = options.bindingService ?? createBindingService({
    store: createBindingStore(file('bindings')), resolveRepository: resolveRepositoryIdentity,
    resolveTransportRepository: options.resolveTransportRepository, validateManagedSshCredential: options.validateManagedSshCredential,
    readManagedSshCredentialPresentation: options.readManagedSshCredentialPresentation, resolveCheckoutAuxiliary: options.resolveCheckoutAuxiliary,
    readTransportAccount: options.readTransportAccount ?? (({ provider, instance, accountId: credentialId, credentialRevision }) =>
      providers.readTransportCredential({ provider, instance, credentialId, credentialRevision })),
    async readProviderSshUrl({ provider, instance }) {
      if (!isString(provider) || !isString(instance)) return null;
      try { return await (await providers.implementation(provider))?.auth?.readSshUrl?.({ instance }) ?? null; }
      catch { return null; }
    },
  });
  const profiles = options.identityProvisioning ?? createGitIdentityProvisioning({ store: { createProfile, getProfiles, updateProfile } });
  const connected = async () => {
    const entries: ConnectedAccount[] = [];
    for (const { id } of providers.list()) {
      try { entries.push(...await (await providers.implementation(id))?.auth.listConnectedAccounts?.() ?? []); }
      catch { continue; }
    }
    return entries;
  };
  const adopt = ({ account, credential }: Pick<ConnectedAccount, 'account' | 'credential'>) => {
    if (!credential?.providerUserId || !Number.isSafeInteger(credential.credentialRevision)) return;
    const { credentialRevision, providerUserId } = credential;
    service.accountConnected({ ...account, credentialRevision, providerUserId }).catch(error =>
      warn('Failed to move repository bindings to the connected account:', error));
  };
  const unavailable = async (identity: AccountEventPayloads['invalidated'], name: 'onAccountInvalidated' | 'onAccountRemoved') => {
    const entry = hasProperties(options) ? options[identity.provider] : undefined;
    const callback = hasProperties(entry) ? entry[name] : undefined;
    await service.accountUnavailable(identity);
    if (!callback) return;
    if (!(callback instanceof Function)) throw new TypeError('callback is not a function');
    await callback(identity);
  };
  providers.events.subscribe({
    connected(event) {
      const { account, user, renews = [] } = event;
      try {
        for (const from of renews) profiles.repointAccountIdentities({ from, to: account });
        profiles.ensureAccountIdentity({ account, user });
      } catch (error) { warn('Failed to provision a Git identity for the connected account:', error); }
      adopt(event);
    },
    invalidated: identity => unavailable(identity, 'onAccountInvalidated'),
    removed: identity => unavailable(identity, 'onAccountRemoved'),
  });
  const shell = registerProviderRoutes(app, {
    providers, oauthFlowRegistry: options.oauthFlowRegistry,
    validateReadContext: createLinkedReadContextValidator({ validateBound: service.validateReadContext, resolveRepository: resolveRepositoryIdentity }),
    validateMutationContext: service.validateMutationContext,
    mutationExecutor: options.mutationExecutor ?? createMutationExecutor({
      store: options.mutationStore ?? createMutationStore(file('mutations')), auditStore: options.auditStore, runtimeIdentity: options.runtimeIdentity,
    }),
    onMutationSucceeded: options.onMutationSucceeded, onMutationStarting: options.onMutationStarting,
  });
  mountInstances(app, providers, options.instanceAliasStore ?? createInstanceAliasStore(file('instance-aliases')));
  mountBindings(app, service, options.onRepositoryTransportChanged);
  app.use(shell.extensionDispatcher);
  app.use('/api/source-control', (_, res) => missing(res));
  void connected().then(entries => entries.forEach(adopt)).catch(error => warn('Failed to repair repository bindings of connected accounts:', error));
  const reads = {
    readBinding: service.get, providers,
    async readCurrentAccountId({ provider, instance }: { provider: string; instance: string }) {
      const impl = await providers.implementation(provider);
      return impl ? impl.auth.readCurrentAccountId({ instance }) : null;
    },
  };
  const contexts = createReadContexts(reads);
  return Object.freeze<ReturnType<Register>>({
    ...service,
    async backfillConnectedIdentities() {
      const entries = (await connected()).map(({ account, user }) => ({ account, user }));
      try { profiles.backfillAccountIdentities(entries); }
      catch (error) { warn('Failed to backfill Git identities for connected accounts:', error); }
    },
    registerExtensionProvider({ descriptor, guest }) {
      providers.registerExtension({ descriptor, guest });
      shell.mountExtension(descriptor);
      void (async () => {
        const impl = await providers.implementation(descriptor.id);
        for (const item of await impl?.auth.listConnectedAccounts() ?? []) adopt(item);
      })().catch(error => warn('Failed to repair repository bindings of an extension provider:', error));
    },
    unregisterExtensionProvider(id) {
      shell.unmountExtension(id);
      providers.unregisterExtension(id);
    },
    readChangeRequestPatch: shell.readChangeRequestPatch, readChangeRequestFile: shell.readChangeRequestFile,
    readLiveSummaries: shell.readLiveSummaries, resolveChangeRequestSource: shell.resolveChangeRequestSource,
    invalidateBranchStatus: shell.invalidateBranchStatus,
    resolveChangeRequestWorktreeSource: createChangeRequestWorktreeSource({ ...reads, readChangeRequestHead: shell.readChangeRequestHead }),
    async readProviderRemote(directory, provider, instance) {
      const match = (await contexts(directory)).find(row => row.provider === provider && row.instance.toLowerCase() === instance.toLowerCase());
      if (!match) return null;
      const impl = await providers.implementation(provider);
      return { remote: match.primaryRemote, sshUrl: await impl?.auth.readSshUrl?.({ instance: match.instance }) ?? null };
    },
  });
};
