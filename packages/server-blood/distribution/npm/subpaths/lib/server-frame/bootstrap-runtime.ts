import { z } from 'zod';
import { registerAgentsOffRoute } from '../client-auth/agents-off-route.js';
import { registerHubExchangeRoute } from '../client-auth/hub-exchange-route.js';
import { directoryGate } from '../directory-reachability/gate.js';
import { createForeignServerRefusal, knownFoldersReader } from '../fs/foreign-server.js';
import { registerNotificationEmitRoutes } from '../notifications/emit-route.js';
import { readUpdateShells } from '../self-update/shells.js';
import { registerAccountLoginRoutes } from '../ui-auth/account-login.js';
import { registerHttpResponseDiagnostics } from './core-routes.js';
import { publishDockerHealthTarget } from './docker-health-target.js';
import { registerFreePortRoute } from './free-port-route.js';
import type * as API from '../../../contracts/lib/server-frame/bootstrap-runtime.js';

const publicOrigin = z.object({ publicOrigin: z.string() });

export const configureHttpServer: typeof API.configureHttpServer = (server, target) => {
  const id = publishDockerHealthTarget(server, target);
  server.keepAliveTimeout = 125_000;
  server.headersTimeout = 126_000;
  return id;
};

export const createBootstrapRuntime: typeof API.createBootstrapRuntime = ({ express, createUiAuth, registerAgentToolRoutes, ...register }) => ({
  setupBaseRoutes(app, options) {
    const {
      accountLogin = null, tunnelAuthController, remoteClientAuthRuntime, getServerId, getServerPort, getTunnelUrl, getDirectCandidateUrls,
      readSettingsFromDiskMigrated, refusesClientKind, agentToolRuntime, sessionRuntime, clientRevoker, verifyAccountGrant,
    } = options;
    registerHttpResponseDiagnostics(app);
    const uiAuthController = createUiAuth({
      password: options.uiPassword, readSettingsFromDiskMigrated, clientAuthController: remoteClientAuthRuntime, accountLogin, getServerId,
    });
    if (uiAuthController.enabled) console.log('UI password protection enabled for browser sessions');
    register.registerCommonRequestMiddleware(app, {
      express, verboseRequestLogs: options.verboseRequestLogs, skipBodyParsing: options.skipBodyParsing,
      authenticateBearerToken: remoteClientAuthRuntime.authenticateBearerToken,
    });
    register.registerServerStatusRoutes(app, {
      process: options.process, openchamberVersion: options.openchamberVersion, runtimeName: options.runtimeName, serverStartedAt: options.serverStartedAt,
      containerInstanceId: options.containerInstanceId, gracefulShutdown: options.gracefulShutdown, getHealthSnapshot: options.getHealthSnapshot,
      getServerId, getServerPort, getTunnelUrl, tunnelAuthController, uiAuthController,
      readOpenCodeLoad: options.readOpenCodeLoad, readConversationRewindSupport: options.readConversationRewindSupport,
    });
    registerAgentToolRoutes?.(app, { express, agentToolRuntime });
    options.limitFailoverRuntime?.registerRoutes(app, express);
    const emitRoutes = registerNotificationEmitRoutes(app, {
      express, isAgentToolRequestAuthorized: req => agentToolRuntime?.authorizeRequest?.(req) === true, emitter: options.pluginNotificationEmitter,
    });
    emitRoutes.registerPluginRoute();

    const { requireApiAuth, runWithClientManagementAuth } = register.registerAuthAndAccessRoutes(app, {
      express, tunnelAuthController, uiAuthController, remoteClientAuthRuntime, clientPairingRuntime: options.clientPairingRuntime,
      getRelayPairingCandidate: options.getRelayPairingCandidate, reconcileRelay: options.reconcileRelay, removeClientPushDevices: options.removeClientPushDevices,
      getPairingTransports: options.getPairingTransports, getDirectCandidateUrls, getServerId, getServerLabel: options.getServerLabel, refusesClientKind,
      readSettingsFromDiskMigrated, normalizeTunnelSessionTtlMs: options.normalizeTunnelSessionTtlMs,
      ...(clientRevoker && { clientRevoker }), ...(verifyAccountGrant && { verifyAccountGrant }),
    });
    if (accountLogin) {
      registerAccountLoginRoutes(app, {
        accountLogin,
        classifyRequestScope: req => tunnelAuthController.classifyRequestScope(req),
        advertisedOrigins: async req => [
          publicOrigin.safeParse(await readSettingsFromDiskMigrated()).data?.publicOrigin, getTunnelUrl(), ...getDirectCandidateUrls(req),
          `http://localhost:${getServerPort()}`, `http://127.0.0.1:${getServerPort()}`,
        ],
        uiSessionsEnabled: () => uiAuthController.enabled,
        issueUiSession: (req, res, account) => uiAuthController.issueAccountSession(req, res, account),
        authorizeTunnelAccounts: isAuthorized => tunnelAuthController.setAccountAuthorizer(isAuthorized),
        issueTunnelSession: async (req, res, account, isAuthorized) => tunnelAuthController.issueAuthorizedSession({
          req, res, isAuthorized, account,
          sessionTtlMs: options.normalizeTunnelSessionTtlMs((await readSettingsFromDiskMigrated())?.tunnelSessionTtlMs),
        }),
      });
    }
    registerAgentsOffRoute(app, { express, runWithClientManagementAuth, remoteClientAuthRuntime });
    registerHubExchangeRoute(app, { express, uiAuthController, remoteClientAuthRuntime, refusesClientKind });
    app.use('/api', createForeignServerRefusal({
      normalizeDirectoryPath: options.normalizeDirectoryPath, readKnownFolders: knownFoldersReader(options.process.env, readSettingsFromDiskMigrated),
    }), directoryGate);
    emitRoutes.registerApiRoute(requireApiAuth);
    registerFreePortRoute({ app, requireAuth: requireApiAuth });
    register.registerTtsRoutes(app, { sayTTSCapability: options.sayTTSCapability });
    register.registerNotificationRoutes(app, {
      uiAuthController, ensurePushInitialized: options.ensurePushInitialized, ensureGlobalWatcherStarted: options.ensureGlobalWatcherStarted,
      getOrCreateVapidKeys: options.getOrCreateVapidKeys, getUiSessionTokenFromRequest: options.getUiSessionTokenFromRequest,
      updateSettingsFromDisk: options.updateSettingsFromDisk, addOrUpdatePushSubscription: options.addOrUpdatePushSubscription,
      removePushSubscription: options.removePushSubscription, addOrUpdateApnsToken: options.addOrUpdateApnsToken, removeApnsToken: options.removeApnsToken,
      updateUiVisibility: options.updateUiVisibility, clearPendingPushBadge: options.clearPendingPushBadge,
      clearSessionPushNotifications: options.clearSessionPushNotifications, isUiVisible: options.isUiVisible,
      getUiNotificationClients: options.getUiNotificationClients, writeSseEvent: options.writeSseEvent,
      getSessionActivitySnapshot: sessionRuntime.getSessionActivitySnapshot, getSessionStateSnapshot: sessionRuntime.getSessionStateSnapshot,
      getPendingBlockingRequestsSnapshot: sessionRuntime.getPendingBlockingRequestsSnapshot, getSessionContextSnapshot: sessionRuntime.getSessionContextSnapshot,
      isRemoteSession: sessionRuntime.isRemoteSession, remoteOriginOf: sessionRuntime.remoteOriginOf,
      isSessionStatusComplete: options.isSessionStatusComplete, setPushInitialized: options.setPushInitialized, isLocalOnlyPushRequest: options.isLocalOnlyPushRequest,
    });
    register.registerOpenChamberRoutes(app, {
      readUpdateShells: () => readUpdateShells(options.updateShellSource), fs: options.fs, os: options.os, path: options.path, process: options.process,
      server: options.server, cliEntry: options.cliEntry, openchamberVersion: options.openchamberVersion, openchamberDataDir: options.openchamberDataDir,
      modelsDevApiUrl: options.modelsDevApiUrl, modelsMetadataCacheTtl: options.modelsMetadataCacheTtl, fetchFreeZenModels: options.fetchFreeZenModels,
      desktopUpdater: options.desktopUpdater, getOpenCodeCompatibility: options.getOpenCodeCompatibility, gracefulShutdown: options.gracefulShutdown, isHubCaller: options.isHubCaller,
    });
    options.registerExternalBridgeRoutes?.(app);
    return { uiAuthController };
  },
});
