import { randomBytes } from 'node:crypto';
import { createServer, type ClientRequest, type IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { createProxyMiddleware } from 'http-proxy-middleware';
import type * as API from '../../../contracts/lib/nodes/preview-domain.js';
import { areRemoteMachinesBlocked, isNetworkAccessBlocked } from '../enterprise-mode.js';
import { PREVIEW_COOKIE, previewAppCookies, previewHost } from './preview-origin.js';

const launch = '/.openchamber-preview/';
const minute = 60000;
const token = () => randomBytes(24).toString('base64url');
const denied = () => areRemoteMachinesBlocked() || isNetworkAccessBlocked();
const cookies = (req: IncomingMessage) => (req.headers.cookie ?? '').split(';').map(pair => pair.trim());
const prefix = `${PREVIEW_COOKIE}=`;
type Grant = { host: string; machine: string; port: number; domain: string; secret: string; expires: number };
function scope(response: IncomingMessage) {
  const values = response.headers['set-cookie'];
  if (values) response.headers['set-cookie'] = previewAppCookies(values);
}
export const previewDomainOf: typeof API.previewDomainOf = input => {
  if (!input || !URL.canParse(input)) return null;
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(url.hostname) ? url : null;
};
export const createDomainPreviews: typeof API.createDomainPreviews = (listeners, readDomain) => {
  const tickets = new Map<string, Grant>();
  const sessions = new Map<string, Grant>();
  const peers = new Set<Socket>();
  const destinations = new WeakMap<IncomingMessage, string>();
  const proxy = createProxyMiddleware({
    changeOrigin: true, proxyTimeout: 30000,
    router(request) {
      const local = destinations.get(request);
      if (!local) throw new Error('Preview is closed');
      return local;
    },
    on: {
      proxyReqWs(req: ClientRequest) {
        req.once('response', scope);
        req.once('upgrade', scope);
      },
      proxyRes(res) {
        delete res.headers['clear-site-data'];
        delete res.headers['service-worker-allowed'];
        res.headers['referrer-policy'] = 'no-referrer';
        scope(res);
      },
    },
  });
  async function current(req: IncomingMessage, ticket?: string) {
    const cookie = cookies(req).find(value => value.startsWith(prefix));
    const grant = ticket === undefined ? sessions.get(cookie?.slice(prefix.length) ?? '') : tickets.get(ticket);
    if (!grant || grant.host !== req.headers.host || Date.now() >= grant.expires || denied()) return null;
    return previewDomainOf(await readDomain())?.origin === grant.domain ? grant : null;
  }
  async function route(req: IncomingMessage, grant: Grant) {
    const pairs = cookies(req);
    if (!pairs.includes(prefix + grant.secret)) return false;
    req.headers.cookie = pairs.filter(value => value && !value.startsWith(prefix)).join('; ');
    for (const key of Object.keys(req.headers)) {
      if (/^(?:(?:authorization|proxy-authorization|forwarded)$|x-forwarded-|x-openchamber-)/.test(key)) delete req.headers[key];
    }
    const port = await listeners.open(grant.machine, grant.port);
    destinations.set(req, `http://127.0.0.1:${port}`);
    return true;
  }
  const server = createServer(async (req, res) => {
    const reject = (status: number, message: string) => {
      res.writeHead(status, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end(message);
    };
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const ticket = url.pathname.startsWith(launch) ? url.pathname.slice(launch.length) : undefined;
      const grant = await current(req, ticket);
      if (!grant) return reject(404, 'This preview has closed. Open it again in OpenChamber.');
      if (ticket === undefined) {
        if (req.headers['service-worker'] || !await route(req, grant)) return reject(403, 'Open this preview from OpenChamber.');
        await proxy(req, res, () => reject(502, 'The dev server did not answer.'));
        return;
      }
      if (req.method !== 'GET' || req.headers['sec-fetch-site'] === 'same-site' || !tickets.delete(ticket)) {
        return reject(403, 'Open the preview on a separate HTTPS site.');
      }
      const session = await current(req) ?? grant;
      session.expires = Date.now() + 480 * minute;
      sessions.set(session.secret, session);
      const origin = `https://${grant.host}`;
      const target = new URL(url.searchParams.get('to') ?? '/', origin);
      if (target.origin !== origin) return reject(400, 'Invalid preview path.');
      res.writeHead(303, { Location: target.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
        'Set-Cookie': `${prefix}${session.secret}; Path=/; Secure; HttpOnly; SameSite=None; Partitioned` }).end();
    } catch {
      if (res.headersSent) res.destroy();
      else reject(502, 'The machine or dev server did not answer.');
    }
  });
  server.on('connection', socket => {
    peers.add(socket);
    socket.once('close', () => peers.delete(socket));
  });
  server.on('upgrade', async (req, socket, head) => {
    try {
      const grant = await current(req);
      if (grant && socket instanceof Socket && req.headers.origin === `https://${grant.host}` && await route(req, grant)) {
        proxy.upgrade(req, socket, head);
      } else socket.destroy();
    } catch { socket.destroy(); }
  });
  let listening: Promise<void> | undefined;
  function start() {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const fail = (error: Error) => { listening = undefined; reject(error); };
    server.once('error', fail);
    server.listen(49642, '127.0.0.1', () => { server.off('error', fail); resolve(); });
    return promise;
  }
  return {
    async open(machine, port, hubHostname) {
      if (denied()) return null;
      const domain = previewDomainOf(await readDomain());
      const site = hubHostname.toLowerCase().replace(/\.$/, '').split('.').slice(-2).join('.');
      if (!domain || !site || domain.hostname === site || domain.hostname.endsWith(`.${site}`)) return null;
      await (listening ??= start());
      for (const entries of [sessions, tickets]) {
        for (const [key, grant] of entries) if (grant.domain !== domain.origin || grant.expires <= Date.now()) entries.delete(key);
      }
      if (sessions.size + tickets.size >= 256) throw new Error('Too many open previews');
      const host = previewHost(domain, machine, port);
      const ticket = token();
      tickets.set(ticket, { machine, port, domain: domain.origin, host, secret: token(), expires: Date.now() + minute });
      return `https://${host}${launch}${ticket}`;
    },
    close() {
      sessions.clear();
      tickets.clear();
      server.close();
      for (const peer of peers) peer.destroy();
    },
  };
};
