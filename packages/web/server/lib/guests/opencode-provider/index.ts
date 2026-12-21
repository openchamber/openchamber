import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { Transform } from 'node:stream';
import type { TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { GUEST_REQUEST_RESPONSE_MAX, GUEST_REQUEST_TIMEOUT_MS, requestedGuestCapabilities, serviceProvides } from '@openchamber/sdk';
import type { GuestCapability } from '@openchamber/sdk';

import { sanitizeSessionListPayload } from '../../opencode/proxy.js';
import { shouldForwardProxyResponseHeader } from '../../../proxy-headers.js';

export type OpenCodeGuest = Parameters<typeof requestedGuestCapabilities>[0] & {
  enabled?: boolean;
  capabilityGrants?: GuestCapability[];
};

export interface GuestOpenCodeProviderOptions {
  currentGuest: (guestId: string) => Promise<OpenCodeGuest | null>;
  buildOpenCodeUrl: (route: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => http.OutgoingHttpHeaders;
}

interface Lease {
  guestId: string;
  calls: Set<AbortController>;
}

interface ListeningProvider {
  server: http.Server;
  url: string;
}

class TransferFailure extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const SESSION_LIST_RAW_MAX = GUEST_REQUEST_RESPONSE_MAX * 8;
const BUFFERED_READS_MAX = SESSION_LIST_RAW_MAX * 2;
const DELIVERY_CHUNK_BYTES = 64 * 1024;

const isTcpAddress = (address: ReturnType<http.Server['address']>): address is AddressInfo =>
  address !== null && typeof address !== 'string';

const READS = [
  /^\/api\/project$/,
  /^\/api\/session$/,
  /^\/api\/session\/active$/,
  /^\/api\/session\/ses_[\w-]+$/,
  /^\/api\/session\/ses_[\w-]+\/message$/,
  /^\/api\/session\/ses_[\w-]+\/message\/msg_[\w-]+$/,
  /^\/api\/event$/,
];

const pathnameOf = (url: string) => {
  const [pathname = ''] = url.split('?', 1);
  return pathname;
};

const isListedRead = (method: string | undefined, url: string) => {
  const pathname = pathnameOf(url);
  return method === 'GET' && READS.some((read) => read.test(pathname));
};

const headerText = (value: string | string[] | undefined) => (
  Array.isArray(value) ? value.join(', ') : (value ?? '')
);

const declaredContentLength = (headers: http.IncomingHttpHeaders): number | null => {
  const raw = headerText(headers['content-length']).trim();
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : Number.POSITIVE_INFINITY;
};

const isEventStream = (pathname: string, status: number, headers: http.IncomingHttpHeaders) => (
  (pathname === '/api/event' && status >= 200 && status < 300)
  || headerText(headers['content-type']).toLowerCase().includes('text/event-stream')
);

const isUncompressedJsonSessionList = (pathname: string, status: number, headers: http.IncomingHttpHeaders) => {
  if (pathname !== '/api/session' || status < 200 || status >= 300) return false;
  if (!headerText(headers['content-type']).toLowerCase().includes('application/json')) return false;
  const encoding = headerText(headers['content-encoding']).trim().toLowerCase();
  return encoding === '' || encoding === 'identity';
};

const sanitizeSessionListBody = (raw: Buffer) => {
  try {
    const parsed: unknown = JSON.parse(raw.toString('utf8'));
    return Buffer.from(JSON.stringify(sanitizeSessionListPayload(parsed)), 'utf8');
  } catch {
    return raw;
  }
};

type HoldBytes = (bytes: number) => void;

const createReadBudget = () => {
  let used = 0;
  return (signal: AbortSignal): HoldBytes => {
    let held = 0;
    return (bytes) => {
      const next = used - held + bytes;
      if (bytes > held) signal.throwIfAborted();
      if (bytes > held && next > BUFFERED_READS_MAX) {
        throw new TransferFailure(503, 'TOO_MANY_READS', 'Too many large OpenCode reads are in progress.');
      }
      used = next;
      held = bytes;
    };
  };
};

const approved = (guest: OpenCodeGuest | null) => {
  const grants = guest?.capabilityGrants;
  return Boolean(guest?.enabled !== false
    && serviceProvides(guest?.service, 'opencode')
    && guest && grants?.includes('opencode')
    && requestedGuestCapabilities(guest).every((capability) => grants.includes(capability)));
};

const answer = (response: http.ServerResponse, status: number, code: string, message: string) => {
  if (response.destroyed || response.writableEnded) return;
  if (response.headersSent) return response.destroy();
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(JSON.stringify({ error: { code, message } }));
};

const forwardResponseHeaders = (
  incomingHeaders: http.IncomingHttpHeaders,
  response: http.ServerResponse,
  { rewritten = false }: { rewritten?: boolean } = {},
) => {
  for (const [name, value] of Object.entries(incomingHeaders)) {
    if (value === undefined) continue;
    const lower = name.toLowerCase();
    if (lower === 'set-cookie') continue;
    if (rewritten && (lower === 'content-encoding' || lower === 'etag')) continue;
    if ((!rewritten && lower === 'content-encoding') || shouldForwardProxyResponseHeader(lower)) {
      response.setHeader(name, value);
    }
  }
};

const deliverBody = async (
  response: http.ServerResponse,
  status: number,
  body: Buffer,
  verifyDelivery: () => Promise<void>,
  signal: AbortSignal,
) => {
  if (status !== 204 && status !== 304) {
    response.setHeader('content-length', String(body.length));
  }
  response.setTimeout(GUEST_REQUEST_TIMEOUT_MS, () => response.destroy());
  response.writeHead(status);
  await pipeline(async function* () {
    for (let offset = 0; offset < body.length; offset += DELIVERY_CHUNK_BYTES) {
      await verifyDelivery();
      yield body.subarray(offset, offset + DELIVERY_CHUNK_BYTES);
    }
  }, response, { signal });
};

const relay = (verifyDelivery: () => Promise<void>) => {
  let bytes = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback) {
      bytes += chunk.length;
      if (bytes > GUEST_REQUEST_RESPONSE_MAX) return done(new Error('OpenCode transfer exceeds the limit.'));
      verifyDelivery().then(() => done(null, chunk), done);
    },
  });
};

const readBoundedBody = async (
  incoming: http.IncomingMessage,
  maxBytes: number,
  verifyDelivery: () => Promise<void>,
  hold: HoldBytes,
): Promise<Buffer> => {
  const declared = declaredContentLength(incoming.headers);
  if (declared !== null && declared > maxBytes) {
    throw new TransferFailure(502, 'RESPONSE_TOO_LARGE', 'OpenCode response exceeds the size limit.');
  }
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const rawChunk of incoming) {
    const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
    bytes += chunk.length;
    if (bytes > maxBytes) {
      throw new TransferFailure(502, 'RESPONSE_TOO_LARGE', 'OpenCode response exceeds the size limit.');
    }
    hold(bytes);
    await verifyDelivery();
    chunks.push(chunk);
  }
  if (!incoming.complete) {
    throw new Error('OpenCode response ended early.');
  }
  return Buffer.concat(chunks, bytes);
};

const readFiniteBody = async (
  incoming: http.IncomingMessage,
  sanitizeList: boolean,
  verifyDelivery: () => Promise<void>,
  hold: HoldBytes,
) => {
  const raw = await readBoundedBody(incoming, sanitizeList ? SESSION_LIST_RAW_MAX : GUEST_REQUEST_RESPONSE_MAX, verifyDelivery, hold);
  const rewritten = raw.length > GUEST_REQUEST_RESPONSE_MAX;
  const body = rewritten ? sanitizeSessionListBody(raw) : raw;
  if (body.length > GUEST_REQUEST_RESPONSE_MAX) {
    throw new TransferFailure(502, 'RESPONSE_TOO_LARGE', 'OpenCode response exceeds the size limit.');
  }
  hold(body.length);
  return { body, rewritten };
};

export const createGuestOpenCodeProvider = ({ currentGuest, buildOpenCodeUrl, getOpenCodeAuthHeaders }: GuestOpenCodeProviderOptions) => {
  const leases = new Map<string, Lease>();
  const openHold = createReadBudget();
  let listening: Promise<ListeningProvider> | null = null;
  let stopped = false;

  const revokeGuest = (guestId: string) => {
    for (const [token, lease] of leases) {
      if (lease.guestId !== guestId) continue;
      leases.delete(token);
      for (const controller of lease.calls) controller.abort();
    }
  };
  const revokeAll = () => {
    for (const lease of leases.values()) revokeGuest(lease.guestId);
  };

  const serve = async (request: http.IncomingMessage, response: http.ServerResponse) => {
    const authorization = request.headers.authorization ?? '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
    const lease = token === null ? undefined : leases.get(token);
    if (!lease || token === null || request.headers.origin !== undefined) {
      answer(response, 403, 'NOT_GRANTED', 'This service has no OpenCode access.');
      return;
    }
    const controller = new AbortController();
    const hold = openHold(controller.signal);
    lease.calls.add(controller);
    const abort = () => controller.abort();
    request.once('aborted', abort);
    response.once('close', abort);
    let lastCheck: Promise<void> = Promise.resolve();
    const isApproved = async () => approved(await currentGuest(lease.guestId)) && leases.get(token) === lease && !controller.signal.aborted;
    try {
      if (!await isApproved()) {
        answer(response, 403, 'NOT_GRANTED', 'OpenCode access is no longer approved.');
        return;
      }
      const url = request.url ?? '';
      if (!isListedRead(request.method, url)) {
        answer(response, 403, 'NOT_A_LISTED_READ', 'OpenCode access covers the listed reads only.');
        return;
      }
      const pathname = pathnameOf(url);
      const target = new URL(buildOpenCodeUrl(url, ''));
      const checkDelivery = async () => {
        if (!await isApproved()) {
          throw new TransferFailure(403, 'NOT_GRANTED', 'OpenCode access is no longer approved.');
        }
        if (new URL(buildOpenCodeUrl(url, '')).origin !== target.origin) {
          throw new TransferFailure(502, 'OPENCODE_UNAVAILABLE', 'The host-selected OpenCode server changed during the transfer.');
        }
      };
      const verifyDelivery = () => {
        lastCheck = checkDelivery();
        return lastCheck;
      };
      const headers = { accept: request.headers.accept ?? '*/*', ...getOpenCodeAuthHeaders() };
      const transport = target.protocol === 'https:' ? https : http;
      await new Promise<void>((resolve, reject) => {
        const upstream = transport.request(target, { method: 'GET', headers, signal: controller.signal }, (incoming) => {
          const handleIncoming = async () => {
            const status = incoming.statusCode;
            if (status === undefined) {
              throw new Error('OpenCode response has no status.');
            }
            if (status >= 300 && status < 400) {
              incoming.resume();
              answer(response, 502, 'UPSTREAM_REDIRECT', 'OpenCode redirected the request; redirects are not followed.');
              return;
            }
            if (isEventStream(pathname, status, incoming.headers)) {
              const declared = declaredContentLength(incoming.headers);
              if (declared !== null && declared > GUEST_REQUEST_RESPONSE_MAX) {
                throw new TransferFailure(502, 'RESPONSE_TOO_LARGE', 'OpenCode response exceeds the size limit.');
              }
              forwardResponseHeaders(incoming.headers, response);
              response.writeHead(status);
              await pipeline(incoming, relay(verifyDelivery), response);
              return;
            }
            const sanitizeList = isUncompressedJsonSessionList(pathname, status, incoming.headers);
            const { body, rewritten } = await readFiniteBody(incoming, sanitizeList, verifyDelivery, hold);
            await verifyDelivery();
            forwardResponseHeaders(incoming.headers, response, { rewritten });
            await deliverBody(response, status, body, verifyDelivery, controller.signal);
          };
          handleIncoming().then(resolve, (error) => {
            incoming.destroy();
            upstream.destroy();
            reject(error);
          });
        });
        upstream.setTimeout(GUEST_REQUEST_TIMEOUT_MS, () => upstream.destroy(new Error('OpenCode request stalled.')));
        upstream.on('error', reject);
        upstream.end();
      });
    } catch (error) {
      if (error instanceof TransferFailure) {
        answer(response, error.status, error.code, error.message);
      } else if (leases.get(token) !== lease) {
        answer(response, 403, 'NOT_GRANTED', 'OpenCode access is no longer approved.');
      } else {
        answer(response, 502, 'OPENCODE_UNAVAILABLE', 'The host-selected OpenCode request failed.');
      }
    } finally {
      controller.abort();
      lease.calls.delete(controller);
      request.off('aborted', abort);
      response.off('close', abort);
      await lastCheck.catch(() => {});
      hold(0);
    }
  };

  const listen = () => new Promise<ListeningProvider>((resolve, reject) => {
    const server = http.createServer((request, response) => { void serve(request, response); });
    server.headersTimeout = GUEST_REQUEST_TIMEOUT_MS;
    server.requestTimeout = GUEST_REQUEST_TIMEOUT_MS;
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      server.unref();
      const address = server.address();
      if (!isTcpAddress(address)) {
        reject(new Error('OpenCode provider has no TCP address.'));
        return;
      }
      resolve({ server, url: `http://127.0.0.1:${address.port}` });
    });
  });

  return {
    environmentFor: async ({ guestId, token }: { guestId: string; token: string }) => {
      const guest = await currentGuest(guestId);
      if (stopped || !approved(guest)) throw new Error('OpenCode access is not approved.');
      listening ??= listen();
      const { url } = await listening;
      if (stopped) throw new Error('The OpenCode provider stopped.');
      leases.set(token, { guestId, calls: new Set() });
      return { OPENCHAMBER_OPENCODE_URL: url };
    },
    revokeGuest,
    revokeAll,
    stop: async () => {
      stopped = true;
      revokeAll();
      if (!listening) return;
      const { server } = await listening;
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
};
