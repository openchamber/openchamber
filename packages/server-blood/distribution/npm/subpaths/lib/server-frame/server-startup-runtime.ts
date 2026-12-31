import { once } from 'node:events';
import { binding } from '../../native.js';
import { hasProperties, isString } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/server-frame/server-startup-runtime.js';
export type * from '../../../contracts/lib/server-frame/server-startup-runtime.js';

type TunnelRequest = NonNullable<API.ListenOptions['startupTunnelRequest']>;
const storm = binding<(times: number[], now: number) => boolean>('npmFrame.storm');
const localAddress = binding<(host: string, port: number) => string>('npmFrame.address');
const tunnelLabel = binding<(mode: string, quick: string, local: string, remote: string) => string>('npmFrame.tunnelLabel');

export const createServerStartupRuntime: typeof API.createServerStartupRuntime = options => {
  const { process, server, tunnelAuthController: tunnels } = options;

  async function notify(ready: API.ServerReadyMessage) {
    const { send } = process;
    if (!(send instanceof Function)) return;
    if (!process.connected) throw new Error('OpenChamber startup IPC channel disconnected before ready notification');
    await new Promise<void>((resolve, reject) => {
      send.call(process, ready, (error: Error | null) => { if (error) reject(error); else resolve(); });
    });
  }

  async function openTunnel(request: TunnelRequest, onReady: API.ListenOptions['onTunnelReady']) {
    const { provider, mode, intent, hostname, token, configPath } = request;
    const label = tunnelLabel(mode, options.TUNNEL_MODE_QUICK, options.TUNNEL_MODE_MANAGED_LOCAL, options.TUNNEL_MODE_MANAGED_REMOTE);
    console.log(`\nInitializing ${label} for provider '${provider}'...`);
    try {
      const started = await options.startTunnelWithNormalizedRequest({
        provider, mode, intent, hostname, token, configPath, selectedPresetId: '', selectedPresetName: '',
      });
      const { publicUrl } = started;
      if (!publicUrl) {
        onReady?.(publicUrl, null);
        return;
      }
      tunnels.setActiveTunnel({ tunnelId: options.crypto.randomUUID(), publicUrl, mode: started.mode });
      const ttl = (await options.readSettingsFromDiskMigrated())?.tunnelBootstrapTtlMs;
      const issued = tunnels.issueBootstrapToken({ ttlMs: ttl === null ? null : options.normalizeTunnelBootstrapTtlMs(ttl) });
      const connectUrl = `${publicUrl.replace(/\/$/, '')}/connect?t=${encodeURIComponent(issued.token)}`;
      if (onReady) {
        onReady(publicUrl, connectUrl);
        return;
      }
      console.log(`\n🌐 Tunnel URL: ${connectUrl}`);
      console.log('🔑 One-time connect link (expires after first use)\n');
    } catch (error) {
      if (!hasProperties(error)) throw new TypeError(`Cannot read properties of ${error} (reading 'message')`);
      console.error(`Failed to start tunnel: ${error.message}`);
      console.log('Continuing without tunnel...');
    }
  }

  return {
    async startListeningAndMaybeTunnel({ port, bindHost, unauthenticatedLan, startupTunnelRequest, onTunnelReady }) {
      const listening = once(server, 'listening');
      server.listen(port, bindHost);
      await listening;
      const address = server.address();
      const activePort = isString(address) ? port : address?.port ?? port;
      await notify({ type: 'openchamber:ready', port: activePort, unauthenticatedLan });
      console.log(`OpenChamber server listening on ${bindHost}:${activePort}`);
      if (unauthenticatedLan) {
        console.warn(`OpenChamber is listening on ${bindHost} without UI authentication (OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN=true). `
          + 'Anyone who can reach the server can access OpenChamber without a UI password.');
      }
      const url = localAddress(bindHost, activePort);
      console.log(`Health check: ${url}/health`);
      console.log(`Web interface: ${url}`);
      if (startupTunnelRequest) await openTunnel(startupTunnelRequest, onTunnelReady);
      return { activePort };
    },
    attachProcessHandlers({ attachSignals }) {
      if (attachSignals && !options.getSignalsAttached()) {
        const stop = async () => { await options.gracefulShutdown(); };
        for (const signal of ['SIGTERM', 'SIGINT', 'SIGQUIT', 'SIGHUP', 'SIGUSR2'] as const) process.on(signal, stop);
        options.setSignalsAttached(true);
        options.syncToHmrState();
      }
      process.on('unhandledRejection', (reason, promise) => { console.error('Unhandled Rejection at:', promise, 'reason:', reason); });
      const times: number[] = [];
      process.on('uncaughtException', error => {
        console.error('Uncaught Exception:', error);
        if (!storm(times, Date.now())) return;
        console.error('More than 10 uncaught exceptions within a minute; shutting down.');
        void options.gracefulShutdown();
      });
    },
  };
};
