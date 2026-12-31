import { randomUUID } from 'node:crypto';
import { SOURCE_CONTROL_OUTBOUND_PATH, TRACKER_OUTBOUND_PATH } from '@openchamber/sdk';
import { registerAgentMemoryRoutes } from '../agent-memory/routes.js';
import { registerProviderIcons } from '../appearance/provider-icon-routes.js';
import { registerAppearanceRoutes } from '../appearance/routes.js';
import { registerThemeRoutes } from '../appearance/theme-routes.js';
import { registerAutoReviewRoutes } from '../auto-review/runtime.js';
import { registerDevServerRoutes } from '../dev-servers/routes.js';
import { registerEnvironmentRoutes } from '../environment/routes.js';
import { registerExtensionWaitsRoutes } from '../extension-waits/routes.js';
import { createRipgrepResolver } from '../fs/ripgrep.js';
import { registerFsRoutes } from '../fs/routes.js';
import { createContributorProvenanceStore } from '../git/contributor-provenance-storage.js';
import { createGitCredentialResolver, createHttpsCredentialReference, parseGitCredentialReference } from '../git/credential-resolver.js';
import { createManagedSshInventory } from '../git/credentials.js';
import { managedSshCommand } from '../git/managed-transport.js';
import { createGitNetworkOperationStore } from '../git/network-operation-storage.js';
import { createNetworkOperations, createTrustedDirectoriesConfig } from '../git/network-operations.js';
import { authorityOf, createWithPlannedRemote, hydrateFollowingPlannedRemotes } from '../git/planned-remotes.js';
import { createGitRepositoryCredentialRuntime } from '../git/repository-credential-runtime.js';
import { createWorktreeInstanceDisposer, registerGitRoutes } from '../git/routes.js';
import * as git from '../git/service.js';
import { createManagedSshCredentialStore } from '../git/ssh-credential-storage.js';
import { createSshPassphraseStore } from '../git/ssh-passphrases.js';
import { readEffectiveGitTransportRevision } from '../git/transport-config.js';
import { configureWorktreeObjectTransfer } from '../git/worktree-population-recovery.js';
import { listInstalledGuests, registerBuiltInGuests } from '../guests/catalog.js';
import { setHostCallbackRoute } from '../guests/host-callback.js';
import { createGuestOpenCodeProvider } from '../guests/opencode-provider/index.js';
import { extensionsPersistPath } from '../guests/persist.js';
import { registerGuestRoutes, settleGuestDeactivationListeners } from '../guests/routes.js';
import { configureGuestOpenCodeProvider } from '../guests/service.js';
import { registerLinearRoutes } from '../linear/routes.js';
import { registerMagicPromptRoutes } from '../magic-prompts/routes.js';
import { registerMarkdownImageGrantRoutes } from '../markdown-image-grants/routes.js';
import { registerMessageQueueRoutes } from '../message-queue/routes.js';
import { registerMessageSearchRoutes } from '../message-search/routes.js';
import { shareWorktreeCreation } from '../node-self/satellite.js';
import { configureSatelliteCredentials } from '../nodes/satellites-git.js';
import { identifyHubCaller, identifyHubStanding } from '../nodes/wiring.js';
import { registerNotificationChannelRoutes } from '../notifications/channel-routes.js';
import { getNpmInfo } from '../npm/npm-registry.js';
import { registerOpenChamberControlRoutes } from '../openchamber-control/routes.js';
import { registerOpenChamberSessionRoutes } from '../openchamber-sessions/routes.js';
import * as agents from '../opencode/agents.js';
import { openCodeCredentialSource } from '../opencode/auth.js';
import * as commands from '../opencode/commands.js';
import { registerConfigEntityRoutes } from '../opencode/config-entity-routes.js';
import { SKILL_DIR, SKILL_SCOPE } from '../opencode/config-files.js';
import * as mcp from '../opencode/mcp.js';
import { registerPluginRoutes } from '../opencode/plugin-routes.js';
import { isExactSemver, parseNpmSpec, parsePathSpec } from '../opencode/plugin-spec.js';
import * as plugins from '../opencode/plugins.js';
import { getProviderSources, removeProviderConfig, upsertProviderConfig } from '../opencode/providers.js';
import { registerOpenCodeRoutes } from '../opencode/routes.js';
import * as skillFiles from '../opencode/skill-files.js';
import { registerSkillRoutes } from '../opencode/skill-routes.js';
import * as skills from '../opencode/skills.js';
import { setWarmingDuration, setWarmingEnabled } from '../opencode/websearch-config.js';
import { registerPrWatchRoutes } from '../pr-watch/routes.js';
import { registerProjectContextRoutes } from '../project-context/routes.js';
import { registerProjectDirectoryRoutes, registerProjectSetupRoutes } from '../projects/routes.js';
import { createProviderReadCache } from '../provider-read-cache/index.js';
import { createExtensionQuotaProviders } from '../quota/extension-quotas.js';
import { registerQuotaRoutes } from '../quota/routes.js';
import { registerRoutingPromptRewrite, registerRoutingRoutes } from '../routing/routes.js';
import { registerScheduledTaskRoutes } from '../scheduled-tasks/routes.js';
import { fillScheduledWorktreeBridge } from '../scheduled-tasks/worktree-bridge.js';
import { registerSessionDraftRoutes } from '../session-drafts/routes.js';
import { registerSessionFoldersRoutes } from '../session-folders/routes.js';
import { registerSessionGoalRoutes } from '../session-goal/routes.js';
import { registerSessionKnowledgeRoutes } from '../session-knowledge/routes.js';
import { registerSessionTodosRoutes } from '../session-todos/routes.js';
import { registerSessionWarmingRoutes } from '../session-warming/routes.js';
import { registerModelVisibility } from '../settings/model-visibility.js';
import { registerProviderAccountSwitch } from '../settings/provider-account-switch.js';
import { isString } from '../shared/object-guards.js';
import { getCacheKey, scanWithCache } from '../skills-catalog/cache.js';
import { getCuratedSkillsSources } from '../skills-catalog/curated-sources.js';
import { fetchGitHubRepoMetas } from '../skills-catalog/github-meta.js';
import { installSkillsFromRepository } from '../skills-catalog/install.js';
import { scanSkillsRepository } from '../skills-catalog/scan.js';
import { parseSkillRepoSource } from '../skills-catalog/source.js';
import { registerSmallModelRoutes } from '../small-model/routes.js';
import * as snippets from '../snippets/snippets.js';
import { createSourceControlAuditStore } from '../source-control/audit-storage.js';
import { createSourceControlAuthStore } from '../source-control/auth-storage.js';
import { createExtensionProviders } from '../source-control/extension-providers.js';
import { createOutboundHandles } from '../source-control/outbound-handles.js';
import { createSourceControlProviders } from '../source-control/provider-registry.js';
import { createPrivateRepositoryIdentityResolver, resolveRepositoryId } from '../source-control/repository-identity.js';
import { registerSourceControlRoutes } from '../source-control/routes.js';
import { createTrackedItemsPersistence } from '../tracked-items/persistence.js';
import { createTrackedItemReaders } from '../tracked-items/readers.js';
import { registerTrackedItemsRoutes } from '../tracked-items/routes.js';
import { createTrackedItemsService } from '../tracked-items/service.js';
import { createTrackerAccounts, trackerAccountsPersistPath } from '../trackers/extension-accounts.js';
import { createTrackerOAuth } from '../trackers/extension-oauth.js';
import { createExtensionTrackers } from '../trackers/extension-trackers.js';
import { registerTrackerRoutes } from '../trackers/routes.js';
import { createServerPublicOriginResolver } from '../trackers/session-origin.js';
import { registerUsageHistoryRoutes } from '../usage-history/routes.js';
import { registerWalkthroughRoutes } from '../walkthrough/routes.js';
import { registerWorkflowRoutes } from '../workflows/routes.js';
import { registerSettingsUtilityRoutes } from './core-routes.js';
import { createFeatureFolderWatches } from './feature-folder-watches.js';
import type { ProviderAccount } from '../git/network-plan-contracts.js';
import type { createBindingService } from '../source-control/binding-service.js';
import type { BindingIntentRequest } from '../source-control/binding-service-contracts.js';
import type { TrackerRegistry } from '../trackers/tracker-contract.js';
import type { WalkthroughRouteService } from '../walkthrough/routes.js';
import type * as API from '../../../contracts/lib/server-frame/feature-routes-runtime.js';

type Options = Parameters<typeof API.createFeatureRoutesRuntime>[0];
type Runtime = ReturnType<typeof API.createFeatureRoutesRuntime>;
type Dependencies = Parameters<Runtime['registerRoutes']>[1];
type SourceControl = ReturnType<typeof registerSourceControlRoutes>;
type Network = ReturnType<typeof createNetworkOperations>;
type Binding = Awaited<ReturnType<ReturnType<typeof createBindingService>['get']>>;
type PullRequestReader = WalkthroughRouteService['getPullRequestDiff'];
type Mutation<Name extends 'onMutationStarting' | 'onMutationSucceeded'> = Parameters<NonNullable<Dependencies['mergeFollowRuntime']>[Name]>[0];
const unsupported = (message: string, details = {}) => Object.assign(new Error(message), { code: 'RUNTIME_UNSUPPORTED', ...details });
const quotaService = () => import('../quota/index.js');
const smallModelService = () => import('../small-model/index.js');

type Trackers = Options['trackers'];
interface TrackerHost { registry(published: Trackers): Trackers & TrackerRegistry }
const trackerHost: TrackerHost = { registry: (registry: Trackers & TrackerRegistry) => registry };

export const createFeatureRoutesRuntime: typeof API.createFeatureRoutesRuntime = ({
  clientReloadDelayMs, trackers, trackerSessionStatus, pluginSwitchStore, isPluginSwitchAvailable, refreshPluginSwitches,
}) => {
  const registry = trackerHost.registry(trackers);
  const runtimeIdentity = Object.freeze({ id: `server_${randomUUID()}`, platform: process.env.OPENCHAMBER_RUNTIME === 'desktop' ? 'desktop' : 'web' });
  const folderWatches = createFeatureFolderWatches();
  let stopPackageWatch = () => {};
  let sourceControl: SourceControl | undefined;
  let network: Network | undefined;
  let worktrees: ReturnType<typeof registerGitRoutes> | undefined;
  let credentials: ReturnType<typeof createGitRepositoryCredentialRuntime> | undefined;
  let magicPrompts: ReturnType<typeof registerMagicPromptRoutes> | undefined;
  let walkthrough: Promise<WalkthroughRouteService> | undefined;

  async function loadWalkthrough(): Promise<WalkthroughRouteService> {
    const [service, pullRequest] = await Promise.all([import('../walkthrough/index.js'), import('../walkthrough/pull-request.js')]);
    const getPullRequestDiff: PullRequestReader = (directory, number, readContext, options) => pullRequest.getPullRequestDiff(directory, number, readContext, {
      allowEmpty: options?.allowEmpty, sourceRepo: options?.sourceRepo, revision: options?.revision, readChangeRequestPatch: sourceControl?.readChangeRequestPatch,
    });
    return {
      ...service,
      getPullRequestDiff,
      readWalkthroughInstructions: async directory => (await magicPrompts?.overridesForDirectory(directory))?.['walkthrough.instructions'] ?? '',
      getPullRequestFileContents: (directory, number, readContext, { path, previousPath, status, sourceRepo, revision, binary }) =>
        pullRequest.getPullRequestFileContents(directory, number, readContext, {
          path, previousPath, status, sourceRepo, revision, binary, readChangeRequestFile: sourceControl?.readChangeRequestFile,
        }),
    };
  }
  const getWalkthroughService = () => (walkthrough ??= loadWalkthrough().catch(error => {
    walkthrough = undefined;
    throw error;
  }));

  const hydrateBoundCheckout: Runtime['hydrateBoundCheckout'] = async ({ directory, parentDirectory, parentRemoteName }) => {
    const hydrate = network?.hydrateBoundCheckout;
    const readBinding = sourceControl?.get;
    if (!hydrate || !readBinding) throw unsupported('Worktree checkout hydration is unavailable');
    return createWithPlannedRemote({
      directory: parentDirectory, remote: undefined, serialize: false, readBinding,
      create: pinned => hydrateFollowingPlannedRemotes(pinned, repositoryAuthority => hydrate({ directory, parentRemoteName, repositoryAuthority })),
    });
  };
  const createChangeRequestWorktree: Runtime['createChangeRequestWorktree'] = async ({ directory, number, name, branchName, startCommand, createCommand }) => {
    if (!worktrees?.createWorktree || !sourceControl?.resolveChangeRequestWorktreeSource) {
      throw unsupported('Worktrees from pull requests are unavailable', { status: 501 });
    }
    const { headBranch, sourceRequest } = await sourceControl.resolveChangeRequestWorktreeSource({ directory, number });
    const branch = branchName || headBranch;
    return worktrees.createWorktree(directory, {
      mode: 'existing', branchName: branch, worktreeName: name || branch, changeRequestSource: sourceRequest,
      ...(startCommand && { startCommand }), ...(createCommand && { createCommand }),
    });
  };

  const registerRoutes: Runtime['registerRoutes'] = async (app, deps) => {
    const {
      crypto, fs, os, path, fsPromises, openchamberDataDir, settingsRuntime, buildOpenCodeUrl, getOpenCodeAuthHeaders, sanitizeProjects,
      validateDirectoryPath, resolveProjectDirectory, resolveOptionalProjectDirectory, resolveGitBinaryForSpawn, projectConfigRuntime,
      getOpenChamberEventClients, writeSseEvent, worktreeBootstrapStore, environmentRuntime, openCodeSharesFilesystem, isManagedOpenCode,
      extensionNotificationChannels = null, prWatchRuntime = null, mergeFollowRuntime = null, workflowRuntime = null,
      onExtensionSessionEventsChanged = () => {}, onExtensionWaitsChanged = () => {}, getActiveTunnel,
    } = deps;
    const { readSettingsFromDisk, readSettingsFromDiskMigrated, persistSettings, persistResolvedSettings } = settingsRuntime;
    const openCode = { buildOpenCodeUrl, getOpenCodeAuthHeaders };
    const dataFile = (name: string) => path.join(openchamberDataDir, name);
    const persistPath = extensionsPersistPath(openchamberDataDir);
    const listGuests = () => listInstalledGuests({ persistPath });
    const currentGuest = async (id: string) => (await listGuests()).find(guest => guest.id === id) ?? null;
    function broadcast<Payload>(payload: Payload) {
      const clients = getOpenChamberEventClients();
      for (const client of clients) {
        try { writeSseEvent(client, payload); } catch { clients.delete(client); }
      }
    }
    const announce = (type: string, properties = {}) => broadcast({ type, properties });

    registerThemeRoutes(app, deps.themeRuntime);
    registerSettingsUtilityRoutes(app, { refreshOpenCodeAfterConfigChange: deps.refreshOpenCodeAfterConfigChange, clientReloadDelayMs });
    registerMessageQueueRoutes(app, deps.messageQueueRuntime);
    registerAutoReviewRoutes(app, deps.autoReviewRuntime);
    if (prWatchRuntime) registerPrWatchRoutes(app, prWatchRuntime);
    if (deps.extensionWaitsRuntime) registerExtensionWaitsRoutes(app, deps.extensionWaitsRuntime);
    registerRoutingRoutes(app, deps.routingRuntime);
    registerRoutingRoutes(app, deps.routingRuntime, true);
    registerRoutingPromptRewrite(app, deps.routingRuntime);
    registerModelVisibility(app, settingsRuntime);
    registerProviderAccountSwitch(app, settingsRuntime);
    registerProviderIcons(app, settingsRuntime);
    registerOpenCodeRoutes(app, {
      ...openCode, crypto, getOpenCodeResolutionSnapshot: deps.getOpenCodeResolutionSnapshot, getOpenCodeUpgradeCapability: deps.getOpenCodeUpgradeCapability,
      upgradeOpenCodeCli: deps.upgradeOpenCodeCli, getOpenCodeCompatibility: deps.getOpenCodeCompatibility, installOpenCodeV2: deps.installOpenCodeV2,
      formatSettingsResponse: deps.formatSettingsResponse, readSettingsFromDiskMigrated, takeSetAsideSettingsFiles: settingsRuntime.takeSetAsideSettingsFiles,
      persistSettings, resolveProjectDirectory, getProviderSources, removeProviderConfig, upsertProviderConfig,
    });
    registerAppearanceRoutes(app, {
      fsPromises, path, crypto, openchamberDataDir, sanitizeProjects, readSettingsFromDiskMigrated, persistSettings, persistResolvedSettings,
      createFsSearchRuntime: deps.createFsSearchRuntime, resolveGitBinaryForSpawn,
    });
    registerScheduledTaskRoutes(app, {
      readSettingsFromDiskMigrated, sanitizeProjects, projectConfigRuntime, scheduledTasksRuntime: deps.scheduledTasksRuntime,
      scheduledTaskService: deps.scheduledTaskService, getOpenChamberEventClients, writeSseEvent, readWaitingPages: deps.readWaitingPages,
    });
    registerOpenChamberSessionRoutes(app, {
      ...openCode, readSettingsFromDiskMigrated, sanitizeProjects, validateDirectoryPath, waitForOpenCodeReady: deps.waitForOpenCodeReady,
      emitSessionCreatedEvent: deps.emitSessionCreatedEvent, worktreeBootstrapStore, hydrateWorktreeCheckout: hydrateBoundCheckout, sessionService: deps.openChamberSessionService,
    });
    registerOpenChamberControlRoutes(app, {
      controlService: deps.openChamberControlService, laterPages: deps.laterPagesRuntime ?? null, hubCallerOf: identifyHubCaller, hubStandingOf: identifyHubStanding,
    });
    if (workflowRuntime) registerWorkflowRoutes(app, workflowRuntime);
    registerMarkdownImageGrantRoutes(app, { ...openCode, fsPromises, path, crypto, validateDirectoryPath });
    registerConfigEntityRoutes(app, { resolveProjectDirectory, resolveOptionalProjectDirectory, ...agents, ...commands, ...mcp, ...snippets });
    registerPluginRoutes(app, {
      ...plugins, resolveOptionalProjectDirectory, getNpmInfo, parseNpmSpec, parsePathSpec, isExactSemver,
      pluginSwitchStore, isPluginSwitchAvailable, refreshPluginSwitches,
    });

    const { getProfiles, getProfile, getGlobalIdentity, resolveRepositoryGitPaths, spawnOutsideProjects } = await import('../git/index.js');
    registerQuotaRoutes(app, { getQuotaProviders: quotaService });
    registerSmallModelRoutes(app, { getSmallModelService: smallModelService });
    registerSessionGoalRoutes(app, deps.openChamberSessionService);

    const gitBinary = resolveGitBinaryForSpawn();
    const authStore = createSourceControlAuthStore({
      filePath: dataFile('source-control-auth.json'),
      async refreshOAuthToken({ provider, origin, refreshToken }) {
        const auth = (await providers.implementation(provider))?.auth;
        if (!auth?.refreshOAuthToken) throw new Error('Source control OAuth renewal is unavailable');
        return auth.refreshOAuthToken({ instance: origin, refreshToken });
      },
    });
    const outboundHandles = (route: string) => {
      const handles = createOutboundHandles();
      setHostCallbackRoute(route, { refusal: handles.refusal, serve: handles.serve });
      return handles;
    };
    const providers = createSourceControlProviders({
      authStore, readSettings: readSettingsFromDisk, configRoot: openchamberDataDir,
      extensionServices: { handles: outboundHandles(SOURCE_CONTROL_OUTBOUND_PATH), persistPath, currentGuest, reconcile: () => extensionHosts.reconcile() },
      hostServices: { github: { readContributorProvenance: (directory: string) => contributorProvenance.read(directory) } },
    });
    const resolveAccount = ({ provider, instance, accountId, credentialRevision }: ProviderAccount & { credentialRevision?: number }) =>
      providers.readTransportCredential({ provider, instance, credentialId: accountId, credentialRevision });
    const contributorProvenance = createContributorProvenanceStore({
      filePath: dataFile('git-contributor-provenance.json'), resolveRepositoryIdentity: resolveRepositoryId, resolveGitPaths: resolveRepositoryGitPaths, fsImpl: fsPromises,
    });
    const auditStore = createSourceControlAuditStore({ filePath: dataFile('source-control-audit.json'), fsImpl: fsPromises });
    const sshStore = createManagedSshCredentialStore({ filePath: dataFile('git-ssh-credentials.json'), fsImpl: fsPromises });
    const passphrases = createSshPassphraseStore(openCodeCredentialSource(openCode));
    const snapshotRoot = dataFile('git-ssh-operation-keys');
    const sshInventory = createManagedSshInventory({
      passphrases, store: sshStore, snapshotRoot, discoveryRoot: path.join(os.homedir(), '.ssh'), managedKeyRoot: dataFile('git-ssh-private-keys'), fsImpl: fsPromises,
    });

    async function syncTransport(directory: BindingIntentRequest['directory'], read: Binding) {
      if (!isString(directory) || !directory.trim() || !credentials) return;
      let credentialHelper = null;
      let sshCommand = null;
      for (const grant of read?.binding?.remotes ?? []) {
        if (grant.readiness !== 'ready' || grant.mode !== 'managed' || !grant.credentialId) continue;
        let reference;
        try { reference = parseGitCredentialReference(grant.credentialId); } catch { continue; }
        if (reference.transport === 'https') credentialHelper = credentials.helperCommand();
        if (reference.transport !== 'ssh' || sshCommand) continue;
        const key = await sshStore.lookup(reference.keyId);
        if (key?.privateKeyPath) sshCommand = managedSshCommand(key.privateKeyPath);
      }
      await git.configureRepositoryTransport(directory, { credentialHelper, sshCommand });
    }

    let trackedItems: ReturnType<typeof createTrackedItemsService> | null = null;
    const readCache = createProviderReadCache({
      sourceControlProviderIds: providers.list().map(descriptor => descriptor.id), trackers,
      onChange: provider => trackedItems?.refreshProvider(provider), onItemRefresh: (provider, item) => trackedItems?.refreshItem(provider, item),
    });
    app.use((req, res, next) => { readCache.middleware(req, res, next); });
    const control = registerSourceControlRoutes(app, {
      onMutationSucceeded: (mutation: Mutation<'onMutationSucceeded'>) => mergeFollowRuntime?.onMutationSucceeded(mutation),
      onMutationStarting: (mutation: Mutation<'onMutationStarting'>) => mergeFollowRuntime?.onMutationStarting(mutation) ?? null,
      onRepositoryTransportChanged: syncTransport, validateManagedSshCredential: sshInventory.assertAvailable,
      readManagedSshCredentialPresentation: sshInventory.presentation, configRoot: openchamberDataDir,
      resolveTransportRepository: createPrivateRepositoryIdentityResolver({ getTransportRevision: directory => readEffectiveGitTransportRevision(directory, { gitBinary }) }),
      auditStore, runtimeIdentity, providers, readTransportAccount: resolveAccount,
      resolveCheckoutAuxiliary: async ({ directory, parentEndpoint, parentRemoteName, kind, path: checkoutPath }: Parameters<Network['inspectCheckoutAuxiliary']>[0]) =>
        await network?.inspectCheckoutAuxiliary?.({ directory, parentEndpoint, parentRemoteName, kind, path: checkoutPath }) ?? null,
    });
    sourceControl = control;
    registerWalkthroughRoutes(app, { getWalkthroughService, validateReadContext: control.validateReadContext });

    const clientFor = (id: string) => [...getOpenChamberEventClients()].find(client => client.openchamberConnectionId === id);
    const readers = createTrackedItemReaders({ readLiveSummaries: control.readLiveSummaries, trackers: registry });
    const items = createTrackedItemsService({
      readers, persistence: createTrackedItemsPersistence({ dataDir: openchamberDataDir }), isConnectionOpen: id => clientFor(id) !== undefined,
      send(id, event) {
        const client = clientFor(id);
        if (!client) return false;
        try {
          writeSseEvent(client, event);
          return true;
        } catch {
          getOpenChamberEventClients().delete(client);
          return false;
        }
      },
    });
    trackedItems = items;
    const settling = new Set<string>();
    deps.globalEventHub?.subscribeEvent(event => {
      const finished = (event?.translated?.() ?? []).some(payload => payload?.type === 'session.idle'
        || (payload?.type === 'session.status' && payload.properties?.status?.type === 'idle'));
      if (!finished) return;
      items.noteTurnFinished();
      readCache.clear();
      const { directory } = event;
      if (!directory || directory === 'global' || settling.has(directory)) return;
      settling.add(directory);
      setTimeout(() => {
        settling.delete(directory);
        announce('openchamber:source-control.activity', { directory });
      }, 3000);
    });
    registerTrackedItemsRoutes(app, { service: items });
    prWatchRuntime?.attach({ trackedItems: items, readers, readProviderRemote: control.readProviderRemote });
    void mergeFollowRuntime?.attach(items).catch(error => console.warn('[merge-follow] attach failed:', error.message));

    async function resolveGitIdentity(id: string) {
      const identity = id === 'global' ? await getGlobalIdentity() : getProfile(id);
      if (!identity?.userName || !identity.userEmail) return null;
      const { userName, userEmail } = identity;
      return id === 'global' ? { userName, userEmail } : { ...identity, userName, userEmail };
    }
    async function validateGitIdentity(id: string) {
      const identity = await resolveGitIdentity(id);
      if (!identity) throw new Error('Git identity profile is unavailable');
      return identity;
    }
    const operationStore = createGitNetworkOperationStore({ filePath: dataFile('git-network-operations.json'), fsImpl: fsPromises });
    const credentialResolver = createGitCredentialResolver({
      passphrases, readTransportCredential: providers.readTransportCredential, describeProvider: providers.describe,
      lookupManagedSshKey: sshStore.lookup, fsImpl: fsPromises, snapshotRoot,
    });
    configureSatelliteCredentials({ readAccount: resolveAccount, credentialResolver }, readSettingsFromDisk);
    registerSkillRoutes(app, {
      ...openCode, ...skills, ...skillFiles, resolveProjectDirectory, resolveOptionalProjectDirectory, readSettingsFromDisk,
      sanitizeSkillCatalogs: deps.sanitizeSkillCatalogs, isUnsafeSkillRelativePath: deps.isUnsafeSkillRelativePath, getOpenCodePort: deps.getOpenCodePort,
      getManagedOpenCodeProcessEnv: deps.getManagedOpenCodeProcessEnv, SKILL_SCOPE, SKILL_DIR, getCuratedSkillsSources, getCacheKey, scanWithCache,
      parseSkillRepoSource, scanSkillsRepository, installSkillsFromRepository, fetchGitHubRepoMetas, getProfiles, getProfile,
      createHttpsCredentialReference, resolveSourceControlAccount: resolveAccount, credentialResolver,
    });
    credentials = createGitRepositoryCredentialRuntime({
      readBinding: control.get, credentialResolver, dataDir: openchamberDataDir, fsPromises,
      getActivePort: deps.getActivePort ?? (() => null), getActiveHost: deps.getActiveHost ?? (() => null),
    });
    credentials.registerRoutes(app);
    const operations = createNetworkOperations({
      validateManagedSshCredential: sshInventory.assertAvailable, resolveSourceControlAccount: resolveAccount, sourceControlProviders: providers.descriptors,
      listConfirmedHttpOrigins: providers.confirmedHttpOrigins, bindClonedRepository: control.bindClonedRepository,
      validateGitTransportContext: control.validateGitTransportContext, validateGitAuxiliaryContext: control.validateGitAuxiliaryContext,
      contributorProvenance, resolveChangeRequestSource: control.resolveChangeRequestSource, credentialResolver, runtimeIdentity, auditStore, operationStore,
      onCheckoutHydrated: directory => git.completeWorktreeCheckoutHydration(directory, { bootstrapStore: worktreeBootstrapStore, disposeInstance: createWorktreeInstanceDisposer(openCode) }),
      spawnImpl: spawnOutsideProjects(gitBinary), fsImpl: fsPromises, pathImpl: path, gitBinary, validateGitIdentity, resolveGitIdentity,
      trustedDirectoriesConfig: createTrustedDirectoriesConfig({ gitBinary }),
    });
    network = operations;
    configureWorktreeObjectTransfer(async input => operations.transferCheckoutObjects({ ...input, repositoryAuthority: authorityOf(await control.get(input.directory)) }));
    await registerBuiltInGuests({ persistPath, root: deps.builtInExtensionsDir });
    await folderWatches.start(deps, announce);

    const extensionHosts = createExtensionProviders({
      listGuests, register: control.registerExtensionProvider, unregister: control.unregisterExtensionProvider,
      dropSection: id => authStore.dropSection(id), emitChanged: () => announce('openchamber:source-control-providers-changed'),
    });
    const extensionTrackers = createExtensionTrackers({
      listGuests, currentGuest, registry: trackers, accounts: createTrackerAccounts({ persistPath: trackerAccountsPersistPath(openchamberDataDir) }),
      handles: outboundHandles(TRACKER_OUTBOUND_PATH), oauth: createTrackerOAuth(), sessionStatus: trackerSessionStatus ?? { forget() {} },
      persistPath, emitChanged: () => announce('openchamber:tracker-providers-changed'),
    });
    const extensionQuotas = createExtensionQuotaProviders({
      listGuests, currentGuest, loadRegistry: quotaService, persistPath, emitChanged: () => announce('openchamber:quota-providers-changed'),
    });
    configureGuestOpenCodeProvider(createGuestOpenCodeProvider({ ...openCode, currentGuest }));
    stopPackageWatch();
    ({ stopPackageWatch } = registerGuestRoutes(app, {
      openchamberDataDir, openchamberVersion: deps.openchamberVersion, resolveGitBinaryForSpawn, resolveOptionalProjectDirectory, getSmallModelService: smallModelService,
      onGuestDeactivated: settleGuestDeactivationListeners([
        { name: 'hand back an extension role', listener: deps.onGuestDeactivated },
        { name: 'withdraw an extension Git host', listener: event => extensionHosts.deactivated(event) },
        { name: 'drop an extension\'s session event subscription', listener: () => onExtensionSessionEventsChanged() },
        { name: 'end an extension\'s waits', listener: () => onExtensionWaitsChanged() },
        { name: 'withdraw an extension notification channel', listener: event => extensionNotificationChannels?.deactivated(event) },
        { name: 'withdraw an extension tracker', listener: event => extensionTrackers.deactivated(event) },
        { name: 'withdraw an extension usage provider', listener: () => extensionQuotas.deactivated() },
      ]),
      async onGuestActivated() {
        const settled = await Promise.allSettled([
          extensionHosts.reconcile(), onExtensionSessionEventsChanged(), onExtensionWaitsChanged(),
          extensionNotificationChannels?.reconcile(), extensionTrackers.reconcile(), extensionQuotas.reconcile(),
        ]);
        const failed = settled.find(result => result.status === 'rejected');
        if (failed) throw failed.reason;
      },
      onGuestsChanged: () => announce('openchamber:guests-changed'),
      onPluginOptionsChanged: guestId => announce('openchamber:guest-plugin-options-changed', { guestId }),
      watchFolderInstalls: true, surfaceViewerHeaders: deps.surfaceViewerHeaders, trackers: registry, gitAccounts: { readAccount: resolveAccount, credentialResolver },
      opencodePlugins: {
        delivery: deps.getOpenCodePluginDelivery ?? (() => 'file'), supportsSecrets: deps.getOpenCodePluginSecretSupport,
        readGlobalEntries: plugins.readGlobalPluginEntries, addGlobalEntry: plugins.addGlobalPluginEntry, refreshManagedConfig: deps.refreshManagedConfig,
      },
      guestNotifier: deps.guestNotifier ?? null,
      workflowReads: workflowRuntime && deps.guestWorkflowScope
        ? { ...deps.guestWorkflowScope, list: workflowRuntime.list, resolveSessionDirectory: deps.openChamberControlService.resolveSessionDirectory } : undefined,
    }));
    const reconcile = (kind: string, extensions: { reconcile(): Promise<void> }) => extensions.reconcile()
      .catch(error => console.warn(`Failed to load extension ${kind}:`, error?.message ?? error));
    await reconcile('Git hosts', extensionHosts);
    await reconcile('trackers', extensionTrackers);
    await reconcile('usage providers', extensionQuotas);
    if (extensionNotificationChannels) {
      registerNotificationChannelRoutes(app, { channels: extensionNotificationChannels });
      await reconcile('notification channels', extensionNotificationChannels);
    }

    const created = shareWorktreeCreation(registerGitRoutes(app, {
      ...openCode, backfillIdentities: control.backfillConnectedIdentities, managedSshInventory: sshInventory, networkOperations: operations, contributorProvenance,
      resolveChangeRequestSource: control.resolveChangeRequestSource, createHttpsCredentialReference, getSourceControlBinding: control.get,
      onBranchRewritten: control.invalidateBranchStatus, resolveSourceControlAccount: resolveAccount, errorRedactionSecrets: [openchamberDataDir], worktreeBootstrapStore,
      emitWorktreeChanged: ({ directories, at }) => announce('openchamber:worktree-changed', { directories, at }),
    }));
    worktrees = created;
    const resolvePublicSessionOrigin = createServerPublicOriginResolver({ getActiveTunnel, readSettings: readSettingsFromDiskMigrated });
    registerTrackerRoutes(app, { registry, resolvePublicSessionOrigin, getActiveTunnel });
    registerLinearRoutes(app, { resolvePublicSessionOrigin, getActiveTunnel });
    fillScheduledWorktreeBridge(deps.scheduledWorktreeBridge, {
      ...openCode, createWorktree: created.createWorktree, createWorktreeInstanceDisposer: created.createWorktreeInstanceDisposer,
      removeWorktree: git.removeWorktree, deleteBranch: git.deleteBranch, isGitRepository: git.isGitRepository, bootstrapStore: worktreeBootstrapStore,
    });
    registerDevServerRoutes(app, { scanner: deps.devServerScanner, getOwnPorts: deps.getOwnPorts });
    magicPrompts = registerMagicPromptRoutes(app, {
      fsPromises, path, openchamberDataDir, runtime: deps.magicPromptRuntime, projectConfigRuntime, readSettingsFromDisk, sanitizeProjects,
      resolvePrimaryWorktreeRoot: git.resolvePrimaryWorktreeRoot, resolveWorktreeTopLevel: git.resolveWorktreeTopLevel,
    });
    registerProjectContextRoutes(app, { projectContextRuntime: deps.projectContextRuntime });
    registerProjectDirectoryRoutes(app, { fsPromises, validateDirectoryPath, readSettingsFromDisk, sanitizeProjects, persistSettings });
    registerProjectSetupRoutes(app, { projectConfigRuntime });
    registerAgentMemoryRoutes(app, { agentMemoryRuntime: deps.agentMemoryRuntime, isAgentMemoryEnabled: deps.isAgentMemoryEnabled });
    registerSessionKnowledgeRoutes(app, { sessionKnowledgeRuntime: deps.sessionKnowledgeRuntime });
    registerMessageSearchRoutes(app, { messageSearchRuntime: deps.messageSearchRuntime });
    registerSessionTodosRoutes(app, { sessionTodosRuntime: deps.sessionTodosRuntime });
    registerUsageHistoryRoutes(app, { usageHistoryRuntime: deps.usageHistoryRuntime });
    registerSessionWarmingRoutes(app, { sessionWarmingRuntime: deps.sessionWarmingRuntime, setGlobalWarming: setWarmingEnabled, setGlobalWarmingDuration: setWarmingDuration });
    registerSessionFoldersRoutes(app, deps.sessionFoldersStore ? { store: deps.sessionFoldersStore } : { fsPromises, path, openchamberDataDir });
    registerSessionDraftRoutes(app, deps.sessionDraftsStore ? { store: deps.sessionDraftsStore } : {
      fsPromises, path, openchamberDataDir, onChanged: updatedAt => announce('openchamber:session-drafts-changed', { updatedAt }),
    });
    const { resolveRipgrepBinary } = createRipgrepResolver({ fs, path, buildSearchPath: deps.buildAugmentedPath });
    registerFsRoutes(app, {
      os, path, fsPromises, crypto, spawn: deps.spawn, normalizeDirectoryPath: deps.normalizeDirectoryPath, resolveProjectDirectory,
      buildAugmentedPath: deps.buildAugmentedPath, resolveGitBinaryForSpawn, resolveRipgrepBinary, openCodeSharesFilesystem,
      openchamberUserConfigRoot: deps.openchamberUserConfigRoot, cloneRepository: operations.cloneRepository, managedChatsRoot: deps.managedChatsRoot,
      environmentRuntime, projectRealpath: target => fsPromises.realpath(target),
    });
    registerEnvironmentRoutes(app, {
      store: deps.environmentStore, runtime: environmentRuntime, listProjects: deps.listConfiguredProjects, isManagedOpenCode, openCodeSharesFilesystem,
      readClaudeConfigDir: () => environmentRuntime.forClaudeQuota().CLAUDE_CONFIG_DIR, onClaudeConfigChanged: () => announce('openchamber:quota-credentials-changed'),
    });
  };

  return {
    registerRoutes, hydrateBoundCheckout, createChangeRequestWorktree,
    publishRepositoryCredentialEndpoint: async () => { await credentials?.publish(); },
    stopFolderWatches() {
      folderWatches.stop();
      stopPackageWatch();
      stopPackageWatch = () => {};
    },
  };
};
