import { randomBytes } from 'node:crypto';
import http, { type IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { areRemoteMachinesBlocked, isNetworkAccessBlocked } from '../enterprise-mode.js';
import type { PreviewListeners } from './preview-listeners.js';
import { PREVIEW_COOKIE as COOKIE, previewAppCookies, previewHost } from './preview-origin.js';

const LAUNCH = '/.openchamber-preview/';
const MINUTE = 60_000;
const INGRESS_PORT = 49642;

export const previewDomainOf = (input: string | undefined): URL | null => {
  if (!input) return null;
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
};

interface PreviewGrant {
  domain: string;
  machine: string;
  port: number;
  host: string;
  secret: string;
  expires: number;
}

const nonce = () => randomBytes(24).toString('base64url');

const scopeResponseCookies = (response: IncomingMessage) => {
  const cookies = response.headers['set-cookie'];
  if (!cookies) return;
  response.headers['set-cookie'] = previewAppCookies(cookies);
};

export function createDomainPreviews(listeners: PreviewListeners, readDomain: () => Promise<string | undefined>) {
  const grants = new Map<string, PreviewGrant>();
  const tickets = new Map<string, PreviewGrant>();
  const target = new WeakMap<IncomingMessage, string>();
  const sockets = new Set<Socket>();
  const proxy = createProxyMiddleware({
    router: (request) => {
      const destination = target.get(request);
      if (!destination) throw new Error('Preview is closed');
      return destination;
    },
    changeOrigin: true,
    proxyTimeout: 30_000,
    on: { proxyReqWs(request: http.ClientRequest) {
      request.once('response', scopeResponseCookies);
      request.once('upgrade', scopeResponseCookies);
    }, proxyRes(response) {
      response.headers['referrer-policy'] = 'no-referrer';
      delete response.headers['clear-site-data'];
      delete response.headers['service-worker-allowed'];
      scopeResponseCookies(response);
    } },
  });
  const grantFor = async (request: IncomingMessage, ticket?: string) => {
    const secret = (request.headers.cookie ?? '').split(';').map((pair) => pair.trim()).find((pair) => pair.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const grant = ticket === undefined ? grants.get(secret ?? '') : tickets.get(ticket);
    if (!grant || grant.host !== request.headers.host || grant.expires <= Date.now() || areRemoteMachinesBlocked() || isNetworkAccessBlocked()) return null;
    return previewDomainOf(await readDomain())?.origin === grant.domain ? grant : null;
  };
  const authorize = async (req: IncomingMessage, grant: PreviewGrant) => {
    const cookies = (req.headers.cookie ?? '').split(';').map((pair) => pair.trim());
    if (!cookies.includes(`${COOKIE}=${grant.secret}`)) return false;
    req.headers.cookie = cookies.filter((pair) => pair && !pair.startsWith(`${COOKIE}=`)).join('; ');
    delete req.headers.authorization;
    delete req.headers['proxy-authorization'];
    for (const key of Object.keys(req.headers)) {
      if (key === 'forwarded' || key.startsWith('x-forwarded-') || key.startsWith('x-openchamber-')) delete req.headers[key];
    }
    const localPort = await listeners.open(grant.machine, grant.port);
    target.set(req, `http://127.0.0.1:${localPort}`);
    return true;
  };
  const server = http.createServer((req, res) => {
    const refuse = (status: number, message: string) => {
      res.writeHead(status, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end(message);
    };
    void (async () => {
      const path = new URL(req.url ?? '/', 'http://localhost');
      const ticket = path.pathname.startsWith(LAUNCH) ? path.pathname.slice(LAUNCH.length) : undefined;
      const grant = await grantFor(req, ticket);
      if (!grant) return refuse(404, 'This preview has closed. Open it again in OpenChamber.');
      if (ticket !== undefined) {
        if (req.method !== 'GET' || req.headers['sec-fetch-site'] === 'same-site' || !tickets.delete(ticket)) return refuse(403, 'Open the preview on a separate HTTPS site.');
        const session = await grantFor(req) ?? grant;
        session.expires = Date.now() + 8 * 60 * MINUTE;
        grants.set(session.secret, session);
        const next = path.searchParams.get('to') ?? '/';
        const origin = `https://${req.headers.host}`;
        const destination = new URL(next, origin);
        if (destination.origin !== origin) return refuse(400, 'Invalid preview path.');
        res.writeHead(303, {
          Location: destination.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
          'Set-Cookie': `${COOKIE}=${session.secret}; Path=/; Secure; HttpOnly; SameSite=None; Partitioned`,
        }).end();
        return;
      }
      if (req.headers['service-worker'] || !await authorize(req, grant)) return refuse(403, 'Open this preview from OpenChamber.');
      await proxy(req, res, () => refuse(502, 'The dev server did not answer.'));
    })().catch(() => { if (!res.headersSent) refuse(502, 'The machine or dev server did not answer.'); else res.destroy(); });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  server.on('upgrade', (req, socket, head) => {
    void (async () => {
      const grant = await grantFor(req);
      if (!(socket instanceof Socket) || !grant || req.headers.origin !== `https://${req.headers.host}` || !await authorize(req, grant)) {
        socket.destroy();
        return;
      }
      proxy.upgrade(req, socket, head);
    })().catch(() => socket.destroy());
  });
  let listening: Promise<void> | null = null;
  const start = () => {
    listening ??= new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => { listening = null; reject(error); };
      server.once('error', onError);
      server.listen(INGRESS_PORT, '127.0.0.1', () => { server.off('error', onError); resolve(); });
    });
    return listening;
  };
  return {
    async open(machine: string, port: number, hubHostname: string) {
      if (areRemoteMachinesBlocked() || isNetworkAccessBlocked()) return null;
      const domain = previewDomainOf(await readDomain());
      const hubSuffix = hubHostname.toLowerCase().replace(/\.$/, '').split('.').slice(-2).join('.');
      if (!domain || !hubSuffix || domain.hostname === hubSuffix || domain.hostname.endsWith(`.${hubSuffix}`)) return null;
      await start();
      for (const entries of [grants, tickets]) {
        for (const [key, grant] of entries) if (grant.expires <= Date.now() || grant.domain !== domain.origin) entries.delete(key);
      }
      if (grants.size + tickets.size >= 256) throw new Error('Too many open previews');
      const host = previewHost(domain, machine, port);
      const ticket = nonce();
      tickets.set(ticket, { domain: domain.origin, machine, port, host, secret: nonce(), expires: Date.now() + MINUTE });
      return `https://${host}${LAUNCH}${ticket}`;
    },
    close() {
      grants.clear();
      tickets.clear();
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}
