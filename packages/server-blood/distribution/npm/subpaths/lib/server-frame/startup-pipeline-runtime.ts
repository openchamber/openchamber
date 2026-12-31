import { recordStartupPerformance } from '../diagnostics/startup-performance.js';
import { orphanSweepSignal } from '../opencode/managed-process-registry.js';
import type * as API from '../../../contracts/lib/server-frame/startup-pipeline-runtime.js';

export const createStartupPipelineRuntime: typeof API.createStartupPipelineRuntime = factories => ({
  async run(options) {
    const startedAt = performance.now();
    recordStartupPerformance('web.pipeline.start');
    const { app, server, express, uiAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade, tunnelAuthController } = options;
    const socket = { server, uiAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade };
    const terminalRuntime = factories.createTerminalRuntime({
      ...socket, app, express, tunnelAuthController, fs: options.fs, path: options.path,
      buildAugmentedPath: options.buildAugmentedPath, searchPathFor: options.searchPathFor, isExecutable: options.isExecutable,
      TERMINAL_INPUT_WS_HEARTBEAT_INTERVAL_MS: options.terminalHeartbeatIntervalMs,
      environmentRuntime: options.environmentRuntime ?? null, broadcastUiEvent: options.broadcastUiEvent,
    });
    const dictationRuntime = factories.createDictationRuntime({ ...socket, app, express, modelsDir: options.dictationModelsDir });
    const messageStreamRuntime = factories.createMessageStreamWsRuntime({
      ...socket, buildOpenCodeUrl: options.buildOpenCodeUrl, getOpenCodeAuthHeaders: options.getOpenCodeAuthHeaders,
      globalEventHub: options.globalEventHub, processForwardedEventPayload: options.processForwardedEventPayload,
      wsClients: options.messageStreamWsClients, triggerHealthCheck: options.triggerHealthCheck, upstreamStallTimeoutMs: options.upstreamStallTimeoutMs,
    });
    options.setupProxy(app);
    if (options.apiOnly) options.staticRoutesRuntime.registerApiOnlyFallbackRoutes(app);
    else options.staticRoutesRuntime.registerStaticRoutes(app);

    const startup = factories.createServerStartupRuntime({
      server, tunnelAuthController, process: options.process, crypto: options.crypto,
      normalizeTunnelBootstrapTtlMs: options.normalizeTunnelBootstrapTtlMs, readSettingsFromDiskMigrated: options.readSettingsFromDiskMigrated,
      startTunnelWithNormalizedRequest: options.startTunnelWithNormalizedRequest, gracefulShutdown: options.gracefulShutdown,
      getSignalsAttached: options.getSignalsAttached, setSignalsAttached: options.setSignalsAttached, syncToHmrState: options.syncToHmrState,
      TUNNEL_MODE_QUICK: options.TUNNEL_MODE_QUICK, TUNNEL_MODE_MANAGED_LOCAL: options.TUNNEL_MODE_MANAGED_LOCAL, TUNNEL_MODE_MANAGED_REMOTE: options.TUNNEL_MODE_MANAGED_REMOTE,
    });
    server.once('listening', () => {
      options.syncExternalBridge().catch(error => console.warn('[ExternalOpenCodePlugin] Failed to publish the runtime bridge:', error instanceof Error ? error.message : String(error)));
    });
    const { port, bindHost, unauthenticatedLan, startupTunnelRequest, onTunnelReady } = options;
    const { activePort } = await startup.startListeningAndMaybeTunnel({ port, bindHost, unauthenticatedLan, startupTunnelRequest, onTunnelReady });
    recordStartupPerformance('web.listener.ready', { durationMs: performance.now() - startedAt });
    options.tunnelRuntimeContext.setActivePort(activePort);
    await options.onListenerReady?.();
    let orphans: AbortSignal | undefined;
    void options.bootstrapOpenCodeAtStartup(() => {
      if (!orphans) options.startGuestOrphanSweep(orphans = orphanSweepSignal());
      return orphans;
    });
    startup.attachProcessHandlers({ attachSignals: options.attachSignals });
    return { terminalRuntime, dictationRuntime, messageStreamRuntime };
  },
});
