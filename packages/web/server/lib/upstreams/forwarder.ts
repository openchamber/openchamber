import http from 'node:http';
import { pipeline } from 'node:stream';
import type { Duplex } from 'node:stream';
import type { IncomingHttpHeaders, IncomingMessage, OutgoingHttpHeaders } from 'node:http';

import { writeSseChunkWithBackpressure } from '../opencode/proxy.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { UpstreamAuth, UpstreamConnections, UpstreamFailure, UpstreamPolicy } from './contracts.js';

export interface InsideRequest {
  method?: string;
  path: string;
  headers?: OutgoingHttpHeaders;
  body?: string | Buffer | null;
  timeoutMs?: number;
}

export interface InsideResponse extends IncomingMessage {
  statusCode: number;
}

type DirectoryRequest = Pick<IncomingMessage, 'headers'> & Partial<Pick<IncomingMessage, 'rawHeaders'>>;

type ForwardOutcome = 'done' | 'unauthorized';
type ConnectionCallback = (...result: [error: unknown] | [error: null, stream: Duplex]) => void;

const MAX_SOCKETS_PER_UPSTREAM = 8;
export const FREE_SOCKET_TIMEOUT_MS = 4_000;

const DROPPED_REQUEST_HEADERS = new Set([
  'cookie',
  'authorization',
  'proxy-authorization',
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'expect',
  'origin',
  'referer',
  'accept-encoding',
  'proxy-connection',
]);
const DROPPED_REQUEST_HEADER_PREFIXES = ['x-forwarded-', 'forwarded', 'sec-websocket-'];

const FORWARDED_RESPONSE_HEADERS = new Set([
  'content-type',
  'content-length',
  'content-disposition',
  'content-range',
  'accept-ranges',
  'cache-control',
  'expires',
  'pragma',
  'etag',
  'last-modified',
  'vary',
  'date',
  'x-accel-buffering',
  'x-next-cursor',
  'x-file-encoding',
]);

const DROPPED_QUERY_PARAMETERS = ['oc_url_token', 'oc_client_token'];

const PAGE_CONTENT_TYPES = /^\s*(?:text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/xml|application\/xml|application\/pdf)\b/i;
const RAW_FILE_CONTENT_TYPES = /^\s*(?:image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)|video\/[a-z0-9.+-]+|audio\/[a-z0-9.+-]+)\s*(?:;|$)/i;
const RAW_FILE_ROUTE = '/api/fs/raw';
const isRawFileRoute = (pathname: string) => pathname.toLowerCase() === RAW_FILE_ROUTE;

const safeDecode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const PERCENT_ESCAPE = /%[0-9a-fA-F]{2}/;

const directoryHeaderValues = (req: DirectoryRequest) => {
  const raw = req.rawHeaders ?? [];
  const values: string[] = [];
  for (let index = 0; index < raw.length; index += 2) {
    const value = raw[index + 1];
    if (raw[index]?.toLowerCase() === 'x-opencode-directory' && value !== undefined) values.push(value);
  }
  if (values.length > 1) return values;
  const header = req.headers['x-opencode-directory'];
  if (header === undefined) return [];
  return Array.isArray(header) ? header : [header];
};

export const directoryHeaderFailure = (req: DirectoryRequest): UpstreamFailure | null => directoryHeaderValues(req).length > 1
  ? { status: 400, code: 'invalid_directory_header', message: 'x-opencode-directory header must appear at most once' }
  : null;

export function requestedDirectories(req: DirectoryRequest, url: URL) {
  const directories: string[] = [];
  for (const key of ['directory', 'location[directory]']) {
    for (const value of url.searchParams.getAll(key)) directories.push(value);
  }
  for (const header of directoryHeaderValues(req)) {
    if (header.length === 0) continue;
    const encoded = req.headers['x-opencode-directory-encoding'] === 'uri' || PERCENT_ESCAPE.test(header);
    directories.push(encoded ? safeDecode(header) : header);
  }
  return directories;
}

export const answerFailure = (res: Response, status: number, code: string, message: string) => {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.status(status).json({ error: message, code });
};

export const refuseRepeatedDirectoryHeader = (req: DirectoryRequest, res: Response, pathname: string) => {
  if (!pathname.toLowerCase().startsWith('/api/')) return false;
  const failure = directoryHeaderFailure(req);
  if (!failure) return false;
  answerFailure(res, failure.status, failure.code, failure.message);
  return true;
};

const hasBody = (req: Pick<IncomingMessage, 'headers'>) => 'content-length' in req.headers || 'transfer-encoding' in req.headers;

export const forwardRequestHeaders = (requestHeaders: IncomingHttpHeaders, host: string, credential: OutgoingHttpHeaders) => {
  const headers: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(requestHeaders)) {
    const lower = name.toLowerCase();
    if (DROPPED_REQUEST_HEADERS.has(lower) || DROPPED_REQUEST_HEADER_PREFIXES.some((prefix) => lower.startsWith(prefix))) continue;
    if (value !== undefined) headers[lower] = value;
  }
  headers.host = host;
  Object.assign(headers, credential);
  headers['accept-encoding'] = 'identity';
  return headers;
};

export const stripCredentialQuery = (url: URL) => {
  for (const parameter of DROPPED_QUERY_PARAMETERS) url.searchParams.delete(parameter);
};

export function createStreamAgents({ connect, host, freeSocketTimeoutMs = FREE_SOCKET_TIMEOUT_MS }: {
  connect: (id: string) => Promise<Duplex>;
  host: (id: string) => string;
  freeSocketTimeoutMs?: number | undefined;
}): UpstreamConnections {
  const agents = new Map<string, http.Agent>();
  return {
    agentFor(id) {
      let agent = agents.get(id);
      if (!agent) {
        agent = new http.Agent({ keepAlive: true, maxSockets: MAX_SOCKETS_PER_UPSTREAM, timeout: freeSocketTimeoutMs });
        Object.assign(agent, {
          createConnection(_options: http.ClientRequestArgs, callback: ConnectionCallback) {
            connect(id).then((stream) => callback(null, stream), (error) => callback(error));
          },
        });
        agents.set(id, agent);
      }
      return agent;
    },
    hostFor: host,
    close() {
      for (const agent of agents.values()) agent.destroy();
      agents.clear();
    },
  };
}

export function createUpstreamForwarder({ connections, auth, policy, logger = console }: {
  connections: UpstreamConnections;
  auth: UpstreamAuth;
  policy: UpstreamPolicy;
  logger?: { warn?: (message: string) => void };
}) {
  const requestInside = async (id: string, { method = 'GET', path: requestPath, headers = {}, body = null, timeoutMs = 0 }: InsideRequest) => {
    if (!await policy.isKnown(id)) throw policy.errors.notFound(id);
    const once = (credential: OutgoingHttpHeaders) => new Promise<InsideResponse>((resolve, reject) => {
      const options: http.ClientRequestArgs = {
        agent: connections.agentFor(id),
        method,
        path: requestPath,
        headers: { ...headers, host: connections.hostFor(id), ...credential, 'accept-encoding': 'identity' },
      };
      if (timeoutMs > 0) options.timeout = timeoutMs;
      const request = http.request(options);
      if (timeoutMs > 0) {
        request.on('timeout', () => request.destroy(policy.errors.timedOut()));
      } else {
        request.setTimeout(0);
      }
      request.on('response', resolve);
      request.on('error', reject);
      request.end(body === null ? undefined : body);
    });
    let response;
    try {
      response = await once(await auth.headersFor(id));
    } catch (error) {
      if (!policy.isStaleStream(error)) throw error;
      response = await once(await auth.headersFor(id));
    }
    if (response.statusCode !== 401) return response;
    response.resume();
    const renewed = await auth.renew(id);
    const again = await once(renewed);
    if (again.statusCode === 401) {
      again.resume();
      throw policy.errors.renewedRefused();
    }
    return again;
  };

  const applyResponseHeaders = (upstream: IncomingMessage, res: Response, innerPath: string) => {
    for (const [name, value] of Object.entries(upstream.headers)) {
      if (!FORWARDED_RESPONSE_HEADERS.has(name) || value === undefined) continue;
      res.setHeader(name, value);
    }
    res.setHeader('x-content-type-options', 'nosniff');
    const contentType = String(upstream.headers['content-type'] ?? '');
    if (isRawFileRoute(innerPath)) {
      if (!RAW_FILE_CONTENT_TYPES.test(contentType)) {
        res.setHeader('content-type', 'application/octet-stream');
        res.setHeader('content-disposition', 'attachment');
      }
    } else if (contentType === '' || PAGE_CONTENT_TYPES.test(contentType)) {
      res.setHeader('content-type', 'text/plain; charset=utf-8');
    }
  };

  const isEventStream = (upstream: IncomingMessage) => String(upstream.headers['content-type'] ?? '').toLowerCase().includes('text/event-stream');

  const pipeEventStream = (upstream: IncomingMessage, res: Response) => {
    const abort = new AbortController();
    let queue = Promise.resolve(true);
    const enqueue = (chunk: Buffer) => {
      queue = queue.catch(() => false).then((canContinue) => (canContinue ? writeSseChunkWithBackpressure(res, chunk, abort.signal) : false));
      return queue;
    };
    res.setHeader('cache-control', 'no-cache');
    res.setHeader('connection', 'keep-alive');
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders?.();
    res.socket?.setNoDelay?.(true);
    const stop = () => {
      abort.abort();
      upstream.destroy();
    };
    res.on('close', stop);
    upstream.on('data', (chunk: Buffer) => {
      enqueue(chunk).then((canContinue) => { if (!canContinue) stop(); });
    });
    upstream.on('end', () => { queue.then(() => { if (!res.writableEnded) res.end(); }); });
    upstream.on('error', () => { queue.then(() => { if (!res.writableEnded) res.end(); }); });
  };

  const forwardOnce = (req: Request, res: Response, { id, innerPath, search, credential }: { id: string; innerPath: string; search: string; credential: OutgoingHttpHeaders }) => new Promise<ForwardOutcome>((resolve, reject) => {
    if (hasBody(req) && req.readableEnded) {
      reject(policy.errors.bodyConsumed());
      return;
    }
    const upstreamRequest = http.request({
      agent: connections.agentFor(id),
      method: req.method,
      path: `${innerPath}${search}`,
      headers: forwardRequestHeaders(req.headers, connections.hostFor(id), credential),
    });
    let settled = false;
    const settle = <Value,>(fn: (value: Value) => void) => (value: Value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    const finish = settle(resolve);
    const fail = settle(reject);
    const onClientGone = () => { if (!res.writableFinished) upstreamRequest.destroy(); };
    res.on('close', onClientGone);

    upstreamRequest.on('response', (upstream: InsideResponse) => {
      if (res.destroyed) {
        upstream.destroy();
        finish('done');
        return;
      }
      if (upstream.statusCode === 401) {
        upstream.resume();
        upstream.on('end', () => finish('unauthorized'));
        upstream.on('error', () => finish('unauthorized'));
        return;
      }
      if (upstream.statusCode >= 300 && upstream.statusCode < 400 && upstream.statusCode !== 304) {
        upstream.resume();
        fail(policy.errors.redirected());
        return;
      }
      res.status(upstream.statusCode);
      applyResponseHeaders(upstream, res, innerPath);
      if (isEventStream(upstream)) {
        pipeEventStream(upstream, res);
        finish('done');
        return;
      }
      pipeline(upstream, res, () => {});
      finish('done');
    });
    upstreamRequest.on('error', (error) => {
      if (res.destroyed) {
        finish('done');
        return;
      }
      fail(error);
    });
    if (hasBody(req)) {
      req.pipe(upstreamRequest);
      req.on('error', () => upstreamRequest.destroy());
    } else {
      upstreamRequest.end();
    }
  });

  const fail = (res: Response, failure: UpstreamFailure) => answerFailure(res, failure.status, failure.code, failure.message);

  const forward = async (req: Request, res: Response, id: string, innerPath: string, search: string) => {
    if (!await policy.isKnown(id)) {
      fail(res, policy.notFound);
      return;
    }
    let credential;
    try {
      credential = await auth.headersFor(id);
    } catch (error) {
      const failure = policy.describeFailure(error);
      logger.warn?.(`${policy.logTag} login to ${policy.name(id)} failed: ${failure.code}`);
      fail(res, failure);
      return;
    }
    try {
      let outcome;
      try {
        outcome = await forwardOnce(req, res, { id, innerPath, search, credential });
      } catch (error) {
        if (!policy.isStaleStream(error) || hasBody(req) || res.headersSent) throw error;
        outcome = await forwardOnce(req, res, { id, innerPath, search, credential });
      }
      if (outcome !== 'unauthorized') return;
      const renewed = await auth.renew(id);
      if (hasBody(req)) {
        fail(res, policy.sessionExpired);
        return;
      }
      const again = await forwardOnce(req, res, { id, innerPath, search, credential: renewed });
      if (again === 'unauthorized') throw policy.errors.renewedRefused();
    } catch (error) {
      const failure = policy.describeFailure(error);
      logger.warn?.(`${policy.logTag} request to ${policy.name(id)} failed: ${failure.code}`);
      fail(res, failure);
    }
  };

  const close = () => {
    connections.close();
    auth.close();
  };

  return { forward, requestInside, close };
}
