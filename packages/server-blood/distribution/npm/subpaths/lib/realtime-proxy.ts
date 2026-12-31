import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { binding } from '../native.js';
import { trackRequestClientConnection } from './client-auth/client-connections.js';
import { openWindowConnection, withoutCredentials } from './nodes/transport.js';
import { asMessage, joinSockets } from './nodes/upstream-socket.js';
import { isProxiedByEnv } from './outbound-proxy.js';
import { isString } from './shared/object-guards.js';
import type { Query, Request } from './shared/http-contracts.js';
import type { RawData } from './shared/websocket-contracts.js';
import type * as API from '../../contracts/lib/realtime-proxy.js';
export type * from '../../contracts/lib/realtime-proxy.js';

interface Target { target: URL; requestHeaders: Record<string, string>; serverId: string }
const SSE_PATH = '/api/openchamber/realtime-proxy/sse';
const WS_PATH = '/api/openchamber/realtime-proxy/ws';
const admit = binding<(config: API.DesktopRuntimeConfig | null, target: URL | null, socket: boolean) => Target | null>('npmFrame.proxyTarget');
const health = z.object({ serverId: z.string() });

function proxyUrl(path: string, localOrigin: string, target: string) {
  const url = new URL(path, localOrigin);
  url.searchParams.set('url', target);
  return url;
}
export const buildRealtimeProxySseUrl: typeof API.buildRealtimeProxySseUrl = (origin, target) => proxyUrl(SSE_PATH, origin, target).toString();
export const buildRealtimeProxyWsUrl: typeof API.buildRealtimeProxyWsUrl = (origin, target) => {
  const url = proxyUrl(WS_PATH, origin, target);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
};

function requestedTarget(req: IncomingMessage & { query?: Query }) {
  const named = req.query?.url;
  const raw = (isString(named) && named) || URL.parse(req.url || '/', 'http://127.0.0.1')?.searchParams.get('url');
  return raw ? URL.parse(raw) : null;
}

function streamHeaders(req: Request, extra: Record<string, string>) {
  const headers: Record<string, string> = {};
  for (const [name, value] of [['Accept', req.headers.accept], ['Last-Event-ID', req.headers['last-event-id']]] as const) {
    const text = String(value ?? '').trim();
    if (text) headers[name] = text;
  }
  return { ...headers, ...extra };
}

async function confirmServer({ target, requestHeaders, serverId }: Target, signal: AbortSignal) {
  for (const headers of [{}, withoutCredentials(requestHeaders)]) {
    const answer = await fetch(new URL('/health', target), { headers, redirect: 'manual', cache: 'no-store', signal });
    const named = answer.ok ? health.safeParse(await answer.json().catch(() => null)).data?.serverId : undefined;
    if (named === serverId) return;
    if (named !== undefined) break;
  }
  throw new Error('A different server answers at this address now');
}

async function openStream(route: Target, headers: Record<string, string>, signal: AbortSignal) {
  const { target, requestHeaders, serverId } = route;
  if (serverId && !isProxiedByEnv(target)) {
    const connection = openWindowConnection({ url: target.origin, headers: requestHeaders, serverId });
    const answer = await connection.request({ path: `${target.pathname}${target.search}`, headers, signal });
    answer.body.once('close', connection.close);
    return { status: answer.status, type: answer.headers['content-type'], cache: answer.headers['cache-control'], body: answer.body };
  }
  if (serverId) await confirmServer(route, signal);
  const answer = await fetch(target.toString(), { headers, redirect: serverId ? 'manual' : 'follow', signal });
  return { status: answer.status, type: answer.headers.get('content-type'), cache: answer.headers.get('cache-control'), body: answer.body };
}

function reject(socket: Duplex, status: string) {
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

function connect(client: WebSocket, { target, requestHeaders, serverId }: Target) {
  const early: [RawData, boolean][] = [];
  const keep = (data: RawData, binary: boolean) => { early.push([data, binary]); };
  client.on('message', keep);
  client.on('error', () => undefined);
  openWindowConnection({ url: target.origin.replace(/^ws/, 'http'), headers: requestHeaders, serverId })
    .openSocket({ pathWithQuery: `${target.pathname}${target.search}`, protocols: [], sendOrigin: true, headers: {}, compress: true })
    .then(upstream => {
      client.off('message', keep);
      if (client.readyState !== WebSocket.OPEN) {
        upstream.close(1001, 'The client left');
        return;
      }
      for (const [data, binary] of early) upstream.send(asMessage(data, binary)).catch(() => undefined);
      joinSockets(client, upstream, { maxQueuedBytes: 32 * 1024 * 1024 });
    }, () => client.close(1011, 'Realtime proxy upstream error'));
}

export const attachRealtimeProxy: typeof API.attachRealtimeProxy = ({ app, server, getDesktopRuntimeConfig, getUiAuthController, isRequestOriginAllowed }) => {
  if (!app || !server || !getDesktopRuntimeConfig) return { stop() {} };
  type Session = Parameters<NonNullable<NonNullable<ReturnType<NonNullable<typeof getUiAuthController>>>['ensureSessionToken']>>[1];
  const authenticated = async (req: IncomingMessage, res: Session) => Boolean(await getUiAuthController?.()?.ensureSessionToken?.(req, res));
  const originAllowed = async (req: IncomingMessage) => {
    try { return await isRequestOriginAllowed?.(req) ?? false; } catch { return false; }
  };

  app.get(SSE_PATH, async (req, res) => {
    if (!await authenticated(req, res)) { res.status(401).json({ error: 'UI authentication required' }); return; }
    if (!await originAllowed(req)) { res.status(403).json({ error: 'Realtime proxy origin is not allowed' }); return; }
    const route = admit(getDesktopRuntimeConfig(), requestedTarget(req), false);
    if (!route) { res.status(404).json({ error: 'Realtime proxy is unavailable' }); return; }
    const abort = new AbortController();
    req.on('close', () => abort.abort());
    res.once('close', trackRequestClientConnection(req, () => res.destroy()));
    try {
      const { status, type, cache, body } = await openStream(route, streamHeaders(req, route.requestHeaders), abort.signal);
      if (status < 200 || status > 299 || !body) { res.status(status || 502).end(); return; }
      res.status(status);
      res.setHeader('Content-Type', type || 'text/event-stream');
      res.setHeader('Cache-Control', cache || 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      for await (const chunk of body) {
        if (abort.signal.aborted) break;
        res.write(chunk);
      }
      res.end();
    } catch (error) {
      if (!abort.signal.aborted && !res.headersSent) res.status(502).json({ error: error instanceof Error ? error.message : 'Realtime proxy failed' });
      else if (!res.destroyed) res.end();
    }
  });

  const sockets = new WebSocketServer({ noServer: true });
  sockets.on('connection', (client, req) => {
    const route = admit(getDesktopRuntimeConfig(), requestedTarget(req), true);
    if (route) connect(client, route);
    else client.close(1008, 'Realtime proxy is unavailable');
  });
  async function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (URL.parse(req.url || '/', 'http://127.0.0.1')?.pathname !== WS_PATH) return;
    if (!await authenticated(req, { setHeader() {} }).catch(() => false)) { reject(socket, '401 Unauthorized'); return; }
    if (!await originAllowed(req)) { reject(socket, '403 Forbidden'); return; }
    try {
      sockets.handleUpgrade(req, socket, head, client => {
        client.once('close', trackRequestClientConnection(req, () => client.terminate()));
        sockets.emit('connection', client, req);
      });
    } catch {
      reject(socket, '403 Forbidden');
    }
  }
  server.on('upgrade', upgrade);
  return {
    stop() {
      server.off('upgrade', upgrade);
      sockets.close();
    },
  };
};
