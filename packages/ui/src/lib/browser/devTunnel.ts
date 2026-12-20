import { z } from 'zod';

import { invokeDesktopCommand, listenForDesktopRelayDevTunnels, postDesktopRelayDevTunnelMessage } from '@/lib/desktopNative';
import { getRuntimeBearerTokenSync, getRuntimeExtraHeadersSync, refreshRuntimeUrlAuthToken } from '@/lib/runtime-auth';
import { getActiveRelayTunnel, isRelayModeActive } from '@/lib/relay/runtime-tunnel';
import { openRuntimeWebSocket } from '@/lib/relay/runtime-socket';
import type { RelayTunnelWebSocket } from '@/lib/relay/tunnel-client';
import { getRuntimeApiBaseUrl, getRuntimeKey, isSshForwardedRuntime, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { isUpstreamKey, upstreamKeyOf, upstreamRootDirectory, type UpstreamKey } from '@/lib/locations/location';
import { traitsOf } from '@/lib/locations/traits';
import { DEV_TUNNEL_HOSTNAME, framableUrl, isLoopbackUrl } from './url';
import { isCapacitorApp } from '@/lib/platform';
import { openMobileDevTunnel, closeMobileDevTunnels } from './mobileDevTunnel';
import { fetchDevServers } from './devServers';

type TunnelResult = { localPort: number };

const localPortByTarget = new Map<string, number>();
const pendingMobilePorts = new Map<string, Promise<number>>();
let mobileTunnelGeneration = 0;
const originByLocalPort = new Map<number, string>();
const relaySockets = new Map<string, RelayTunnelWebSocket>();
const pendingRelayConnections = new Set<string>();

const tunnelPath = (upstream: UpstreamKey, port: number): string => {
  const directory = upstreamRootDirectory(upstream);
  return directory
    ? `/api/dev-tunnel?port=${port}&directory=${encodeURIComponent(directory)}`
    : `/api/dev-tunnel?port=${port}`;
};

const openRelayConnection = async (connectionId: string, remotePort: number, upstream: UpstreamKey): Promise<void> => {
  if (!getActiveRelayTunnel()) {
    pendingRelayConnections.delete(connectionId);
    postDesktopRelayDevTunnelMessage(connectionId, { type: 'close' });
    return;
  }
  await refreshRuntimeUrlAuthToken(getRuntimeApiBaseUrl());
  if (!pendingRelayConnections.has(connectionId) || !getActiveRelayTunnel()) return;
  const url = getRuntimeUrlResolver().websocket(tunnelPath(upstream, remotePort));
  const socket = openRuntimeWebSocket(url);
  relaySockets.set(connectionId, socket);
  socket.binaryType = 'arraybuffer';
  socket.onopen = () => postDesktopRelayDevTunnelMessage(connectionId, { type: 'ready' });
  socket.onmessage = (event) => postDesktopRelayDevTunnelMessage(connectionId, { type: 'data', data: event.data instanceof ArrayBuffer ? event.data : new TextEncoder().encode(event.data) });
  socket.onerror = () => postDesktopRelayDevTunnelMessage(connectionId, { type: 'close' });
  socket.onclose = () => {
    pendingRelayConnections.delete(connectionId);
    relaySockets.delete(connectionId);
    postDesktopRelayDevTunnelMessage(connectionId, { type: 'close' });
  };
};

listenForDesktopRelayDevTunnels(({ connectionId, remotePort, upstream, message }) => {
  switch (message.type) {
    case 'data': {
      const socket = relaySockets.get(connectionId);
      if (socket && message.data) socket.send(message.data);
      return;
    }
    case 'close':
      pendingRelayConnections.delete(connectionId);
      relaySockets.get(connectionId)?.close();
      relaySockets.delete(connectionId);
      return;
    case 'connect':
      if (!isUpstreamKey(upstream)) {
        postDesktopRelayDevTunnelMessage(connectionId, { type: 'close' });
        return;
      }
      pendingRelayConnections.add(connectionId);
      void openRelayConnection(connectionId, remotePort, upstream).catch(() => {
        pendingRelayConnections.delete(connectionId);
        postDesktopRelayDevTunnelMessage(connectionId, { type: 'close' });
      });
  }
});

const isDesktopRuntime = (): boolean => (
  typeof window !== 'undefined' && Boolean(window.__OPENCHAMBER_ELECTRON__)
);

const localOrigin = (): string => globalThis.window?.__OPENCHAMBER_LOCAL_ORIGIN__ ?? '';

const isRemoteRuntime = (baseUrl: string): boolean => {
  if (!baseUrl) return false;
  if (isRelayModeActive()) return true;
  try {
    const parsed = new URL(baseUrl, typeof window !== 'undefined' ? window.location.href : undefined);
    const localOrigin = typeof window !== 'undefined' ? window.__OPENCHAMBER_LOCAL_ORIGIN__ : '';
    if (localOrigin && parsed.origin === localOrigin) return false;
    if (isDesktopRuntime() && isSshForwardedRuntime()) return true;
    return !isLoopbackUrl(parsed.toString());
  } catch {
    return false;
  }
};

export const isRemoteWebLoopbackUrl = (url: string, directory?: string | null): boolean => {
  if (!url || isDesktopRuntime() || !isLoopbackUrl(url) || !globalThis.window) return false;
  if (traitsOf(directory).preview !== 'direct') return true;
  return isRemoteRuntime(getRuntimeApiBaseUrl() || globalThis.window.location.href);
};

let hubRefusingThisBrowser: string | null = null;

export const hubThatRefusedPreview = (): string | null => hubRefusingThisBrowser;

const isHubOnThisComputer = (): boolean => (
  Boolean(globalThis.window) && !isCapacitorApp() && hubRefusingThisBrowser === null
  && !isRemoteRuntime(getRuntimeApiBaseUrl() || globalThis.window.location.href)
);

const opensMachinePreviewInThisBrowser = (directory: string | null | undefined): boolean => (
  traitsOf(directory).preview === 'tunnel' && !isDesktopRuntime() && !isCapacitorApp()
);

export const tunnelsInThisBrowser = (url: string, directory?: string | null): boolean => (
  isRemoteWebLoopbackUrl(url, directory) && (isCapacitorApp() || opensMachinePreviewInThisBrowser(directory))
);

export const isPreviewUnreachableFromHere = (directory: string | null | undefined): boolean => (
  traitsOf(directory).preview !== 'direct' && !isDesktopRuntime() && !isCapacitorApp() && !opensMachinePreviewInThisBrowser(directory)
);

export const opensPreviewOutsideTheApp = (directory: string | null | undefined): boolean => {
  const { preview } = traitsOf(directory);
  return preview === 'direct' || (preview === 'tunnel' && isHubOnThisComputer());
};

export const resolveIframeBrowserUrl = (url: string, directory?: string | null): string => (
  isRemoteWebLoopbackUrl(url, directory) ? '' : framableUrl(url)
);

export const reachesDevServersThroughTunnel = (): boolean => (
  isDesktopRuntime() && isRemoteRuntime(getRuntimeApiBaseUrl())
);

const loopbackPort = (url: string): number => {
  try {
    const parsed = new URL(url);
    const port = Number.parseInt(parsed.port || (parsed.protocol === 'https:' ? '443' : '80'), 10);
    return Number.isInteger(port) && port > 0 ? port : 0;
  } catch {
    return 0;
  }
};

const rewriteToLocalPort = (url: string, localPort: number, mobile = false): string => {
  try {
    const parsed = new URL(url);
    parsed.protocol = 'http:';
    parsed.hostname = mobile ? '127.0.0.1' : DEV_TUNNEL_HOSTNAME;
    parsed.port = String(localPort);
    return parsed.toString();
  } catch {
    return url;
  }
};

const rememberOriginalOrigin = (url: string, localPort: number): void => {
  try {
    originByLocalPort.set(localPort, new URL(url).origin);
  } catch {
    // Unparseable input never reaches here; nothing to record.
  }
};

export class DevTunnelUnavailableError extends Error {
  readonly onlyOnHub: string | null;
  readonly retryable: boolean;

  constructor(message: string, { onlyOnHub = null, retryable = true }: { onlyOnHub?: string | null; retryable?: boolean } = {}) {
    super(message);
    this.name = 'DevTunnelUnavailableError';
    this.onlyOnHub = onlyOnHub;
    this.retryable = retryable && onlyOnHub === null;
  }
}

const FINAL_LISTENER_REFUSALS = new Set([400, 403, 404]);

const previewListenerSchema = z.object({ url: z.string().url() });
const domainLaunchSchema = z.object({ launchUrl: z.string().url() });
const previewRefusalSchema = z.object({ code: z.literal('preview_not_local'), hub: z.string().min(1) });

type PreviewListenerRequest = (directory: string, port: number) => Promise<Response>;

const requestHubPreviewListener: PreviewListenerRequest = async (directory, port) => {
  const response = await runtimeFetch('/api/openchamber/nodes/preview-listeners', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ directory, port }),
  });
  if (response.ok) await confirmMachinePort(`http://localhost:${port}`, directory, port);
  return response;
};

const openHubPreviewListener = async (url: string, directory: string, port: number, request: PreviewListenerRequest): Promise<string> => {
  const response = await request(directory, port).catch(() => null);
  const body: unknown = response ? await response.json().catch(() => null) : null;
  const refusal = response?.status === 403 ? previewRefusalSchema.safeParse(body) : null;
  if (refusal?.success) {
    hubRefusingThisBrowser = refusal.data.hub;
    throw new DevTunnelUnavailableError(url, { onlyOnHub: refusal.data.hub });
  }
  const launch = response?.ok ? domainLaunchSchema.safeParse(body).data : null;
  if (launch) {
    const destination = new URL(launch.launchUrl);
    if (destination.protocol !== 'https:' || destination.origin === window.location.origin || destination.username || destination.password) {
      throw new DevTunnelUnavailableError(url, { retryable: false });
    }
    const original = new URL(url);
    destination.searchParams.set('to', original.pathname + original.search + original.hash);
    return destination.href;
  }
  const answer = response?.ok ? previewListenerSchema.safeParse(body) : null;
  const localPort = answer?.success ? loopbackPort(answer.data.url) : 0;
  if (!localPort) throw new DevTunnelUnavailableError(url, { retryable: !response || !FINAL_LISTENER_REFUSALS.has(response.status) });
  rememberOriginalOrigin(url, localPort);
  return rewriteToLocalPort(url, localPort);
};

const confirmMachinePort = async (url: string, directory: string, port: number) => {
  const discovery = await fetchDevServers(undefined, directory);
  if (discovery.kind !== 'ready' || !discovery.servers.some((server) => server.port === port)) {
    throw new DevTunnelUnavailableError(url);
  }
};

export const resolveBrowsableUrl = async (url: string, directory?: string | null, requestListener = requestHubPreviewListener): Promise<string> => {
  if (directory && isLoopbackUrl(url) && opensMachinePreviewInThisBrowser(directory)) {
    const port = loopbackPort(url);
    if (port) return openHubPreviewListener(url, directory, port, requestListener);
  }
  if (!url || (!isDesktopRuntime() && !isCapacitorApp()) || !isLoopbackUrl(url)) return url;

  const needsTunnel = traitsOf(directory).preview !== 'direct';
  const baseUrl = getRuntimeApiBaseUrl() || (needsTunnel ? localOrigin() : '');
  if (!needsTunnel && !isRemoteRuntime(baseUrl)) return url;

  const port = loopbackPort(url);
  if (!port) return url;

  const upstream = upstreamKeyOf(directory);
  if (directory && traitsOf(directory).preview === 'tunnel' && isCapacitorApp()) await confirmMachinePort(url, directory, port);
  const key = `${baseUrl}|${upstream}|${port}`;
  const cached = localPortByTarget.get(key);
  if (cached) {
    rememberOriginalOrigin(url, cached);
    return rewriteToLocalPort(url, cached, isCapacitorApp());
  }

  try {
    if (isCapacitorApp()) {
      let pendingPort = pendingMobilePorts.get(key);
      if (!pendingPort) {
        let openedPort = 0;
        pendingPort = openMobileDevTunnel(tunnelPath(upstream, port), () => {
          if (!openedPort || localPortByTarget.get(key) !== openedPort) return;
          localPortByTarget.delete(key);
          originByLocalPort.delete(openedPort);
        }).then((value) => {
          openedPort = value;
          return value;
        });
        pendingMobilePorts.set(key, pendingPort);
      }
      try {
        const generation = mobileTunnelGeneration;
        const mobilePort = await pendingPort;
        if (generation !== mobileTunnelGeneration) throw new DevTunnelUnavailableError(url);
        localPortByTarget.set(key, mobilePort);
        rememberOriginalOrigin(url, mobilePort);
        return rewriteToLocalPort(url, mobilePort, true);
      } finally {
        if (pendingMobilePorts.get(key) === pendingPort) pendingMobilePorts.delete(key);
      }
    }
    const result = await invokeDesktopCommand<TunnelResult>('desktop_dev_tunnel_open', {
      baseUrl,
      port,
      upstream,
      relay: isRelayModeActive(),
      targetKey: getRuntimeKey(),
      clientToken: getRuntimeBearerTokenSync(),
      requestHeaders: getRuntimeExtraHeadersSync(),
    });
    if (!result || !Number.isInteger(result.localPort) || result.localPort <= 0) {
      throw new DevTunnelUnavailableError(url);
    }
    localPortByTarget.set(key, result.localPort);
    rememberOriginalOrigin(url, result.localPort);
    return rewriteToLocalPort(url, result.localPort);
  } catch (error) {
    if (error instanceof DevTunnelUnavailableError) throw error;
    throw new DevTunnelUnavailableError(url);
  }
};

export const canOpenFrameExternally = (address: string, loadedUrl: string, directory?: string | null): boolean => (
  !(isCapacitorApp() && isRemoteWebLoopbackUrl(address, directory))
  && (!tunnelsInThisBrowser(address, directory) || Boolean(loadedUrl))
);

export const frameExternalUrl = async (address: string, loadedUrl: string, directory?: string | null, requestListener = requestHubPreviewListener): Promise<string> => (
  tunnelsInThisBrowser(address, directory) ? resolveBrowsableUrl(address, directory, requestListener) : loadedUrl || address
);

export const shouldTunnelLoopbackUrl = (url: string, directory?: string | null): boolean => {
  if (!url || !isDesktopRuntime() || !isLoopbackUrl(url)) return false;
  if (traitsOf(directory).preview === 'direct' && !isRemoteRuntime(getRuntimeApiBaseUrl())) return false;
  const port = loopbackPort(url);
  return port > 0 && !originByLocalPort.has(port);
};

export const toDisplayUrl = (url: string): string => {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== DEV_TUNNEL_HOSTNAME && parsed.hostname !== '127.0.0.1') return url;
    const origin = originByLocalPort.get(Number.parseInt(parsed.port || '0', 10));
    if (!origin) return url;
    return `${origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url;
  }
};

const resetDevTunnelCache = (): void => {
  hubRefusingThisBrowser = null;
  localPortByTarget.clear();
  pendingMobilePorts.clear();
  mobileTunnelGeneration += 1;
  originByLocalPort.clear();
  pendingRelayConnections.clear();
  for (const socket of relaySockets.values()) socket.close();
  relaySockets.clear();
  closeMobileDevTunnels();
  if (isDesktopRuntime()) void invokeDesktopCommand('desktop_relay_dev_tunnel_close_all').catch(() => {});
};

if (typeof window !== 'undefined') {
  subscribeRuntimeEndpointChanged(resetDevTunnelCache);
}
