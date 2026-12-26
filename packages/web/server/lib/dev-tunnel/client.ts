import net from 'node:net';
import type { OutgoingHttpHeaders } from 'node:http';
import { openWindowConnection } from '../nodes/transport.js';
import type { RouteConnection } from '../nodes/transport.js';
import type { UpstreamSocket } from '../nodes/upstream-socket.js';
import type {
  DevTunnel,
  DevTunnelClientOptions,
  DevTunnelInfo,
  DevTunnelOpenOptions,
  DevTunnelOpenResult,
  DevTunnelTarget,
  TunnelDial,
  TunnelListener,
  TunnelListenerOptions,
} from './contracts.js';

const MAX_PENDING_BYTES = 256 * 1024;
const MAX_QUEUED_BYTES = 8 * 1024 * 1024;
const HANDSHAKE_TIMEOUT_MS = 15_000;
const END_GRACE_MS = 30_000;

const UPSTREAM_KEY = /^(?:host|(space|node):([0-9a-f]{12}))$/;
const UPSTREAM_ROOT = Object.freeze({ space: '/spaces', node: '/nodes' });

const hasErrorMessage = (value: unknown): value is { message?: unknown } => value != null;
const isPipeAddress = (value: net.AddressInfo | string): value is string => typeof value === 'string';

const isUpstreamKey = (value: unknown): value is string => typeof value === 'string' && UPSTREAM_KEY.test(value);

const upstreamDirectoryOf = (upstream: string) => {
  const match = UPSTREAM_KEY.exec(upstream);
  if (!match) throw new Error('A valid upstream key is required');
  const [, kind, id] = match;
  return kind === 'space' || kind === 'node' ? `${UPSTREAM_ROOT[kind]}/${id}` : null;
};

const tunnelUrlOf = (baseUrl: string, port: number, upstream: string) => {
  const parsed = new URL('/api/dev-tunnel', baseUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`The remote base URL must be http(s); got "${parsed.protocol}"`);
  }
  parsed.searchParams.set('port', String(port));
  const directory = upstreamDirectoryOf(upstream);
  if (directory) parsed.searchParams.set('directory', directory);
  return parsed;
};

const headerTexts = (headers: OutgoingHttpHeaders) => Object.fromEntries(
  Object.entries(headers).flatMap(([name, value]) => (value === undefined ? [] : [[name, String(value)]])),
);

const dialServer = (connection: RouteConnection, pathWithQuery: string): TunnelDial => (events) => {
  let upstream: UpstreamSocket | null = null;
  let closed = false;
  connection.openSocket({ pathWithQuery, protocols: [], sendOrigin: false, headers: {} }).then((socket) => {
    if (closed) {
      socket.close(1000, 'The browser closed the connection');
      return;
    }
    upstream = socket;
    events.open();
    socket.onMessage((message) => events.data(Buffer.isBuffer(message.data) ? message.data : Buffer.from(message.data)));
    socket.onClose(events.close);
  }, events.error);
  return {
    send: (chunk) => upstream?.send({ data: chunk, binary: true }).catch(() => undefined) ?? null,
    close: () => {
      closed = true;
      upstream?.close(1000, 'The browser closed the connection');
    },
    pause: () => upstream?.pause(),
    resume: () => upstream?.resume(),
  };
};

export const listenTunnel = async ({
  remotePort,
  dial,
  logger = console,
  handshakeTimeoutMs = HANDSHAKE_TIMEOUT_MS,
  maxQueuedBytes = MAX_QUEUED_BYTES,
  endGraceMs = END_GRACE_MS,
  onConnection,
  onConnectionClosed,
}: TunnelListenerOptions): Promise<TunnelListener> => {
  const sockets = new Set<net.Socket>();

  const server = net.createServer((socket) => {
    socket.setNoDelay(true);
    sockets.add(socket);
    onConnection?.();

    let state: 'connecting' | 'open' | 'ending' | 'closed' = 'connecting';
    let pendingWrites: Buffer[] = [];
    let pendingBytes = 0;
    let upstream: ReturnType<TunnelDial> | null = null;
    let endTimer: ReturnType<typeof setTimeout> | null = null;

    const handshakeTimer = setTimeout(() => {
      logger.warn?.(`[dev-tunnel] handshake timed out for port ${remotePort}`);
      teardown();
    }, handshakeTimeoutMs);

    function teardown() {
      if (state === 'closed') return;
      state = 'closed';
      clearTimeout(handshakeTimer);
      if (endTimer !== null) clearTimeout(endTimer);
      pendingWrites = [];
      pendingBytes = 0;
      sockets.delete(socket);
      try { socket.destroy(); } catch { void 0; }
      try { upstream?.resume(); } catch { void 0; }
      try { upstream?.close(); } catch { void 0; }
      onConnectionClosed?.();
    }

    const send = (chunk: Buffer) => {
      const sent = upstream?.send(chunk);
      if (!sent) return;
      socket.pause();
      sent.then(() => { if (state === 'open') socket.resume(); }, () => { if (state === 'open') teardown(); });
    };

    const endAfterUpstream = () => {
      if (state !== 'open') {
        teardown();
        return;
      }
      state = 'ending';
      socket.end();
      endTimer = setTimeout(teardown, endGraceMs);
      endTimer.unref?.();
    };

    try {
      upstream = dial({
        open: () => {
          if (state !== 'connecting') return;
          state = 'open';
          clearTimeout(handshakeTimer);
          const queued = pendingWrites;
          pendingWrites = [];
          pendingBytes = 0;
          for (const chunk of queued) send(chunk);
          socket.resume();
        },
        data: (chunk) => {
          if (state !== 'open' || socket.destroyed) return;
          if (socket.write(chunk)) return;
          if (socket.writableLength > maxQueuedBytes) {
            logger.warn?.(`[dev-tunnel] dropped a connection whose browser fell too far behind on port ${remotePort}`);
            teardown();
            return;
          }
          upstream?.pause();
        },
        error: (error) => {
          logger.warn?.(`[dev-tunnel] upstream failed for port ${remotePort}: ${hasErrorMessage(error) && error.message || error}`);
          teardown();
        },
        close: endAfterUpstream,
      });
    } catch (error) {
      logger.warn?.(`[dev-tunnel] failed to dial upstream for port ${remotePort}: ${hasErrorMessage(error) && error.message || error}`);
      teardown();
      return;
    }

    socket.on('data', (chunk) => {
      if (state === 'open') {
        send(chunk);
        return;
      }
      if (state !== 'connecting') return;

      pendingWrites.push(chunk);
      pendingBytes += chunk.length;
      if (pendingBytes > MAX_PENDING_BYTES) {
        logger.warn?.(`[dev-tunnel] dropped a connection that buffered too much for port ${remotePort}`);
        teardown();
        return;
      }
      socket.pause();
    });
    socket.on('drain', () => { if (state === 'open') upstream?.resume(); });
    socket.on('error', teardown);
    socket.on('close', teardown);
  });

  const localPort = await new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      const address = server.address();
      if (!address || isPipeAddress(address)) {
        reject(new Error('Failed to bind a local tunnel port'));
        return;
      }
      resolve(address.port);
    });
  });

  server.on('error', (error) => {
    logger.warn?.(`[dev-tunnel] listener error for port ${remotePort}: ${error?.message || error}`);
  });

  return {
    localPort,
    close: () => {
      for (const socket of sockets) {
        try { socket.destroy(); } catch { void 0; }
      }
      try { server.close(); } catch { void 0; }
    },
  };
};

export const createDevTunnelClient = ({
  logger = console,
  handshakeTimeoutMs = HANDSHAKE_TIMEOUT_MS,
}: DevTunnelClientOptions = {}) => {
  const tunnels = new Map<string, DevTunnel>();
  const tunnelKey = (baseUrl: string, remotePort: number, upstream: string) => `${baseUrl}|${upstream}|${remotePort}|`;

  const closeTunnel = (key: string) => {
    const tunnel = tunnels.get(key);
    if (!tunnel) return false;
    tunnels.delete(key);
    tunnel.close();
    return true;
  };

  return {
    async open({ baseUrl, port, headers = {}, upstream = 'host', serverId = '' }: DevTunnelOpenOptions): Promise<DevTunnelOpenResult> {
      const remotePort = Number.parseInt(String(port), 10);
      if (!Number.isInteger(remotePort) || remotePort <= 0 || remotePort > 65535) {
        throw new Error('A valid remote port is required');
      }
      const base = String(baseUrl || '').trim();
      if (!base) throw new Error('A remote base URL is required');
      if (!isUpstreamKey(upstream)) throw new Error('A valid upstream key is required');

      const key = `${tunnelKey(base, remotePort, upstream)}${JSON.stringify([serverId, headers])}`;
      const existing = tunnels.get(key);
      if (existing) return { localPort: existing.localPort, reused: true };

      const target = tunnelUrlOf(base, remotePort, upstream);
      const connection = openWindowConnection({ url: target.origin, headers: headerTexts(headers), serverId });
      const listener = await listenTunnel({ remotePort, dial: dialServer(connection, `${target.pathname}${target.search}`), logger, handshakeTimeoutMs });
      const concurrent = tunnels.get(key);
      if (concurrent) {
        listener.close();
        return { localPort: concurrent.localPort, reused: true };
      }
      tunnels.set(key, { ...listener, remotePort, baseUrl: base, upstream });
      return { localPort: listener.localPort, reused: false };
    },

    close({ baseUrl, port, upstream = 'host' }: DevTunnelTarget) {
      const target = tunnelKey(String(baseUrl || '').trim(), Number.parseInt(String(port), 10), upstream);
      const keys = [...tunnels.keys()].filter((key) => key.startsWith(target));
      for (const key of keys) closeTunnel(key);
      return keys.length > 0;
    },

    closeAll() {
      for (const key of [...tunnels.keys()]) closeTunnel(key);
    },

    list(): DevTunnelInfo[] {
      return [...tunnels.values()].map(({ localPort, remotePort, baseUrl, upstream }) => ({ localPort, remotePort, baseUrl, upstream }));
    },
  };
};
