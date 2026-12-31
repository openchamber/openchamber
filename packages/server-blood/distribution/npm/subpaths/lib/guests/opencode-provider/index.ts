import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GUEST_REQUEST_RESPONSE_MAX as limit, GUEST_REQUEST_TIMEOUT_MS as timeout,
  requestedGuestCapabilities, serviceProvides } from '@openchamber/sdk';
import type * as API from '../../../../contracts/lib/guests/opencode-provider/index.js';
import { shouldForwardProxyResponseHeader } from '../../../proxy-headers.js';
import { sanitizeSessionListPayload } from '../../../proxy-sessions.js';
import { isString } from '../input-guards.js';
export type { OpenCodeGuest, GuestOpenCodeProviderOptions } from '../../../../contracts/lib/guests/opencode-provider/index.js';

type Lease = { guestId: string; calls: Set<AbortController> };
type Check = () => Promise<void>;
type Hold = (bytes: number) => void;
class Failure extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
const reads = /^\/api\/(?:project|event|session(?:\/(?:active|ses_[\w-]+(?:\/message(?:\/msg_[\w-]+)?)?))?)$/;
const revoked = () => new Failure(403, 'NOT_GRANTED', 'OpenCode access is no longer approved.');
const unavailable = (message: string) => new Failure(502, 'OPENCODE_UNAVAILABLE', message);
const tooLarge = () => new Failure(502, 'RESPONSE_TOO_LARGE', 'OpenCode response exceeds the size limit.');
function approved(guest: API.OpenCodeGuest | null) {
  if (!guest || guest.enabled === false || !serviceProvides(guest.service, 'opencode')) return false;
  const grants = guest.capabilityGrants;
  return grants?.includes('opencode') && requestedGuestCapabilities(guest).every(key => grants.includes(key));
}
function answer(response: ServerResponse, error: Failure) {
  if (response.destroyed || response.writableEnded) return;
  if (response.headersSent) { response.destroy(); return; }
  response.writeHead(error.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(JSON.stringify({ error: { code: error.code, message: error.message } }));
}
function headers(source: IncomingMessage, response: ServerResponse, rewritten = false) {
  for (const [name, value] of Object.entries(source.headers)) {
    if (value === undefined || name === 'set-cookie' || (rewritten && (name === 'etag' || name === 'content-encoding'))) continue;
    if (name === 'content-encoding' || shouldForwardProxyResponseHeader(name)) response.setHeader(name, value);
  }
}
function shrink(raw: Buffer) {
  try { return Buffer.from(JSON.stringify(sanitizeSessionListPayload(JSON.parse(raw.toString('utf8'))))); }
  catch { return raw; }
}
async function transfer(source: IncomingMessage, response: ServerResponse, path: string, check: Check, hold: Hold, signal: AbortSignal) {
  const status = source.statusCode;
  if (status === undefined) throw new Error('OpenCode response has no status.');
  if (status >= 300 && status < 400) {
    source.resume();
    return answer(response, new Failure(502, 'UPSTREAM_REDIRECT', 'OpenCode redirected the request; redirects are not followed.'));
  }
  const success = status >= 200 && status < 300;
  const mime = source.headers['content-type']?.toLowerCase() ?? '';
  const events = (success && path === '/api/event') || mime.includes('text/event-stream');
  const encoding = source.headers['content-encoding']?.trim().toLowerCase();
  const list = success && path === '/api/session' && mime.includes('application/json') && (!encoding || encoding === 'identity');
  const max = !events && list ? 8 * limit : limit;
  const length = source.headers['content-length']?.trim();
  if (length && /^\d+$/.test(length) && Number(length) > max) throw tooLarge();
  let count = 0;
  if (events) {
    headers(source, response);
    response.writeHead(status);
    const guard = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        count += chunk.length;
        if (count > limit) return done(new Error('OpenCode transfer exceeds the limit.'));
        check().then(() => done(null, chunk), done);
      },
    });
    await pipeline(source, guard, response);
    return;
  }
  const chunks: Buffer[] = [];
  for await (const data of source) {
    const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data);
    count += chunk.length;
    if (count > max) throw tooLarge();
    hold(count);
    await check();
    chunks.push(chunk);
  }
  if (!source.complete) throw new Error('OpenCode response ended early.');
  const raw = Buffer.concat(chunks, count);
  const body = count > limit ? shrink(raw) : raw;
  if (body.length > limit) throw tooLarge();
  hold(body.length);
  await check();
  headers(source, response, count > limit);
  if (status !== 204) response.setHeader('content-length', String(body.length));
  response.setTimeout(timeout, () => response.destroy());
  response.writeHead(status);
  await pipeline(async function* () {
    for (let offset = 0; offset < body.length; offset += 65536) {
      await check();
      yield body.subarray(offset, offset + 65536);
    }
  }, response, { signal });
}
export const createGuestOpenCodeProvider: typeof API.createGuestOpenCodeProvider = ({
  currentGuest, buildOpenCodeUrl, getOpenCodeAuthHeaders,
}) => {
  const leases = new Map<string, Lease>();
  let used = 0;
  let stopped = false;
  let listener: Promise<{ server: http.Server; url: string }> | undefined;
  function revokeGuest(id: string) {
    for (const [key, lease] of leases) {
      if (lease.guestId !== id) continue;
      leases.delete(key);
      for (const call of lease.calls) call.abort();
    }
  }
  function revokeAll() { for (const lease of leases.values()) revokeGuest(lease.guestId); }
  async function serve(req: IncomingMessage, res: ServerResponse) {
    const auth = req.headers.authorization;
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : undefined;
    const lease = token === undefined ? undefined : leases.get(token);
    if (!lease || token === undefined || req.headers.origin !== undefined) {
      return answer(res, new Failure(403, 'NOT_GRANTED', 'This service has no OpenCode access.'));
    }
    const controller = new AbortController();
    const { signal } = controller;
    const abort = () => controller.abort();
    lease.calls.add(controller);
    req.once('aborted', abort);
    res.once('close', abort);
    let reserved = 0;
    let last = Promise.resolve();
    const hold = (size: number) => {
      const total = used - reserved + size;
      if (size > reserved) {
        signal.throwIfAborted();
        if (total > 16 * limit) throw new Failure(503, 'TOO_MANY_READS', 'Too many large OpenCode reads are in progress.');
      }
      used = total;
      reserved = size;
    };
    const allowed = async () => approved(await currentGuest(lease.guestId)) && leases.get(token) === lease && !signal.aborted;
    try {
      if (!await allowed()) throw revoked();
      const url = req.url ?? '';
      const path = url.split('?', 1)[0] ?? '';
      if (req.method !== 'GET' || !reads.test(path)) throw new Failure(403, 'NOT_A_LISTED_READ', 'OpenCode access covers the listed reads only.');
      const target = new URL(buildOpenCodeUrl(url, ''));
      const verify = async () => {
        if (!await allowed()) throw revoked();
        if (new URL(buildOpenCodeUrl(url, '')).origin !== target.origin) {
          throw unavailable('The host-selected OpenCode server changed during the transfer.');
        }
      };
      const check = () => { last = verify(); return last; };
      const request = target.protocol === 'https:' ? https.request : http.request;
      await new Promise<void>((resolve, reject) => {
        const upstream = request(target, { signal, method: 'GET', headers: { accept: req.headers.accept ?? '*/*', ...getOpenCodeAuthHeaders() } },
          source => {
            transfer(source, res, path, check, hold, signal).then(resolve, error => {
              source.destroy();
              upstream.destroy();
              reject(error);
            });
          });
        upstream.setTimeout(timeout, () => upstream.destroy(new Error('OpenCode request stalled.')));
        upstream.on('error', reject);
        upstream.end();
      });
    } catch (error) {
      if (error instanceof Failure) answer(res, error);
      else answer(res, leases.get(token) === lease ? unavailable('The host-selected OpenCode request failed.') : revoked());
    } finally {
      abort();
      lease.calls.delete(controller);
      req.off('aborted', abort);
      res.off('close', abort);
      await last.catch(() => undefined);
      hold(0);
    }
  }
  async function listen() {
    const server = http.createServer(serve);
    server.headersTimeout = timeout;
    server.requestTimeout = timeout;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
    });
    server.unref();
    const address = server.address();
    if (!address || isString(address)) throw new Error('OpenCode provider has no TCP address.');
    return { server, url: `http://127.0.0.1:${address.port}` };
  }
  return {
    async environmentFor({ guestId, token }) {
      const guest = await currentGuest(guestId);
      if (stopped || !approved(guest)) throw new Error('OpenCode access is not approved.');
      const { url } = await (listener ??= listen());
      if (stopped) throw new Error('The OpenCode provider stopped.');
      leases.set(token, { guestId, calls: new Set() });
      return { OPENCHAMBER_OPENCODE_URL: url };
    },
    revokeGuest, revokeAll,
    async stop() {
      stopped = true;
      revokeAll();
      if (!listener) return;
      const { server } = await listener;
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
};
