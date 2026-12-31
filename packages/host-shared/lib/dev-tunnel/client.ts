import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { text as readText } from 'node:stream/consumers';
import tls from 'node:tls';
import { WebSocket } from 'ws';
import { z } from 'zod';
import type { OutgoingHttpHeaders } from 'node:http';
import type {
  ConfirmedRequest,
  DevTunnel,
  DevTunnelClientOptions,
  DevTunnelInfo,
  DevTunnelOpenOptions,
  DevTunnelOpenResult,
  DevTunnelTarget,
  TunnelDial,
  TunnelListener,
  TunnelListenerOptions,
} from './client-contracts.js';

const MAX_PENDING_BYTES = 256 * 1024;
const MAX_QUEUED_BYTES = 8 * 1024 * 1024;
const HANDSHAKE_TIMEOUT_MS = 15_000;
const END_GRACE_MS = 30_000;
const MAX_HEALTH_BYTES = 64 * 1024;

const healthSchema = z.object({ serverId: z.string() });

const UPSTREAM_KEY = /^(?:host|(space|node):([0-9a-f]{12}))$/;
const UPSTREAM_ROOT = Object.freeze({ space: '/spaces', node: '/nodes' });

const hasErrorMessage = (value: unknown): value is { message?: unknown } => value != null;
export class ServerNotNamedError extends Error {
  constructor() {
    super('No OpenChamber answered at this address');
    this.name = 'ServerNotNamedError';
  }
}

const isPipeAddress = (value: net.AddressInfo | string): value is string => typeof value === 'string';

const isUpstreamKey = (value: unknown): value is string => typeof value === 'string' && UPSTREAM_KEY.test(value);

const upstreamDirectoryOf = (upstream: string) => {
  const match = UPSTREAM_KEY.exec(upstream);
  if (!match) throw new Error('A valid upstream key is required');
  const [, kind, id] = match;
  return kind === 'space' || kind === 'node' ? `${UPSTREAM_ROOT[kind]}/${id}` : null;
};

const toWebSocketUrl = (baseUrl: string, port: number, upstream: string) => {
  const parsed = new URL('/api/dev-tunnel', baseUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`The remote base URL must be http(s); got "${parsed.protocol}"`);
  }
  parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  parsed.searchParams.set('port', String(port));
  const directory = upstreamDirectoryOf(upstream);
  if (directory) parsed.searchParams.set('directory', directory);
  return parsed.toString();
};

const dialServer = ({ protocol, hostname, port }: URL) => {
  const host = hostname.replace(/^\[|\]$/g, '');
  const socket = protocol === 'wss:' || protocol === 'https:'
    ? tls.connect({ host, port: Number(port) || 443, servername: net.isIP(host) ? '' : host, ALPNProtocols: ['http/1.1'] })
    : net.connect({ host, port: Number(port) || 80 });
  return socket.on('error', () => undefined);
};

const askServerId = (socket: net.Socket, host: string, headers: OutgoingHttpHeaders, signal: AbortSignal) => (
  new Promise<{ serverId: string | null; kept: boolean }>((resolve, reject) => {
    const agent = Object.assign(new http.Agent({ keepAlive: true }), { createConnection: () => socket });
    let serverId: string | null = null;
    socket.once('free', () => resolve({ serverId, kept: !socket.destroyed }));
    socket.once('close', () => resolve({ serverId, kept: false }));
    const request = http.request({ path: '/health', headers: { ...headers, host, 'accept-encoding': 'identity' }, agent, signal }, (response) => {
      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MAX_HEALTH_BYTES) socket.destroy();
        else chunks.push(chunk);
      });
      response.on('error', () => socket.destroy());
      response.on('end', () => {
        if (response.statusCode !== 200) return;
        try {
          serverId = healthSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8'))).serverId;
        } catch {
          serverId = null;
        }
      });
    });
    request.once('socket', (stream) => stream.emit('agentRemove'));
    request.on('error', () => {
      socket.destroy();
      if (signal.aborted) reject(new Error('The server did not name itself in time'));
    });
    request.end();
  })
);

const withoutCredentials = (headers: OutgoingHttpHeaders): OutgoingHttpHeaders => Object.fromEntries(
  Object.entries(headers).filter(([name]) => !['authorization', 'cookie'].includes(name.toLowerCase())),
);

const connectToServer = async (target: URL, headers: OutgoingHttpHeaders, serverId: string, signal: AbortSignal) => {
  let socket = dialServer(target);
  try {
    let answer = await askServerId(socket, target.host, {}, signal);
    if (answer.serverId === null) {
      if (!answer.kept) socket = dialServer(target);
      answer = await askServerId(socket, target.host, withoutCredentials(headers), signal);
    }
    if (answer.serverId === null) throw new ServerNotNamedError();
    if (answer.serverId !== serverId) throw new Error('A different OpenChamber answers at this address now');
    return answer.kept ? socket : dialServer(target);
  } catch (error) {
    socket.destroy();
    throw error;
  }
};

export const fetchFromServer = async (
  address: string,
  { method, headers, body, serverId, identitySignal, signal }: ConfirmedRequest,
): Promise<Response> => {
  const target = new URL(address);
  const socket = await connectToServer(target, headers, serverId, identitySignal);
  try {
    identitySignal.throwIfAborted();
    const request = http.request({
      method,
      path: `${target.pathname}${target.search}`,
      headers: { ...headers, host: target.host, connection: 'close', 'content-length': Buffer.byteLength(body) },
      createConnection: () => socket,
      signal: signal(),
    });
    const answered = once(request, 'response');
    request.end(body);
    const [response]: http.IncomingMessage[] = await answered;
    if (!response) throw new Error('The server closed the connection without an answer');
    const answer = new Headers();
    for (const [name, values] of Object.entries(response.headersDistinct)) for (const value of values ?? []) answer.append(name, value);
    const text = await readText(response);
    return new Response(text || null, { status: response.statusCode ?? 500, headers: answer });
  } finally {
    socket.destroy();
  }
};

const openTunnelSocket = (target: string, headers: OutgoingHttpHeaders, events: Parameters<TunnelDial>[0], socket?: net.Socket) => {
  const options = { headers, perMessageDeflate: false };
  const upstream = new WebSocket(target, socket ? { ...options, createConnection: () => socket } : options);
  upstream.binaryType = 'nodebuffer';
  upstream.on('open', events.open);
  upstream.on('message', (data) => {
    if (Buffer.isBuffer(data)) events.data(data);
    else events.data(Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data));
  });
  upstream.on('error', events.error);
  upstream.on('close', events.close);
  return upstream;
};

const dialWebSocket = (target: string, headers: OutgoingHttpHeaders, serverId: string): TunnelDial => (events) => {
  const closing = new AbortController();
  let upstream: WebSocket | null = null;
  if (serverId) {
    connectToServer(new URL(target), headers, serverId, closing.signal).then((socket) => {
      if (closing.signal.aborted) socket.destroy();
      else upstream = openTunnelSocket(target, headers, events, socket);
    }).catch((error: Error) => { if (!closing.signal.aborted) events.error(error); });
  } else {
    upstream = openTunnelSocket(target, headers, events);
  }
  return {
    send: (chunk) => {
      upstream?.send(chunk);
      return null;
    },
    close: () => {
      closing.abort();
      upstream?.close();
    },
    pause: () => { upstream?.pause(); },
    resume: () => { upstream?.resume(); },
  };
};

export const listenTunnel = async ({
  remotePort,
  dial,
  logger = console,
  handshakeTimeoutMs = HANDSHAKE_TIMEOUT_MS,
  maxPendingBytes = MAX_PENDING_BYTES,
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
      if (pendingBytes > maxPendingBytes) {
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
    server,
    sockets,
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
  maxPendingBytes = MAX_PENDING_BYTES,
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

      const target = toWebSocketUrl(base, remotePort, upstream);
      const listener = await listenTunnel({ remotePort, dial: dialWebSocket(target, headers, serverId), logger, handshakeTimeoutMs, maxPendingBytes });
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
