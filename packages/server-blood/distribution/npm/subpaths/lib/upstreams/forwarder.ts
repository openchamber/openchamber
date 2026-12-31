import http from 'node:http';
import { pipeline, type Duplex, type Readable } from 'node:stream';
import type { IncomingHttpHeaders, IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import { binding } from '../../native.js';
import { collectCapped, writeSseChunkWithBackpressure } from '../../stream-io.js';
import { isForwardingHeader } from '../security/client-address.js';
import { decodeDirectoryHeader } from '../shared/directory-header.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { UpstreamFailure, UpstreamPolicy, UpstreamRequester } from './contracts.js';
import type * as API from '../../../contracts/lib/upstreams/forwarder.js';
export type { ForwardOptions, InsideRequest, InsideResponse } from '../../../contracts/lib/upstreams/forwarder.js';

type Outcome = 'done' | 'unauthorized';
type Connected = (...result: [error: unknown] | [error: null, stream: Duplex]) => void;
interface Target { id: string; path: string; search: string; credential: OutgoingHttpHeaders; options: API.ForwardOptions }
interface Answer { status: number; headers: IncomingHttpHeaders; body: Readable; accepted?: boolean }

const directoryValues = binding<(raw: string[], headers: IncomingHttpHeaders) => string[]>('npmFrame.directory');
const requestHeaders = binding<(headers: IncomingHttpHeaders, host: string, credential: OutgoingHttpHeaders, forwarding: typeof isForwardingHeader) => OutgoingHttpHeaders>('npmFrame.headers');
const answerHeaders = binding<(headers: IncomingHttpHeaders, res: Response, path: string, type: string) => void>('npmFrame.answer');
const mayRetry = binding<<Failure>(policy: UpstreamPolicy, error: Failure, sendsBody: boolean, res: Response) => boolean>('npmFrame.retry');

export const FREE_SOCKET_TIMEOUT_MS = 4000;
export const MAX_ADAPTED_ANSWER_BYTES = 8 * 1024 * 1024;
export const stripCredentialQuery = binding<typeof API.stripCredentialQuery>('npmFrame.strip');
export const directoryHeaderFailure: typeof API.directoryHeaderFailure = req => directoryValues(req.rawHeaders ?? [], req.headers).length > 1
  ? { status: 400, code: 'invalid_directory_header', message: 'x-opencode-directory header must appear at most once' }
  : null;
export const requestedDirectories: typeof API.requestedDirectories = (req, url) => [
  ...url.searchParams.getAll('directory'),
  ...url.searchParams.getAll('location[directory]'),
  ...directoryValues(req.rawHeaders ?? [], req.headers).filter(value => value.length > 0)
    .map(value => decodeDirectoryHeader(value, req.headers['x-opencode-directory-encoding'])),
];
export const answerFailure: typeof API.answerFailure = (res, status, code, message) => {
  if (res.headersSent) res.destroy();
  else res.status(status).json({ error: message, code });
};
export const refuseRepeatedDirectoryHeader: typeof API.refuseRepeatedDirectoryHeader = (req, res, pathname) => {
  const failure = pathname.toLowerCase().startsWith('/api/') ? directoryHeaderFailure(req) : null;
  if (failure) answerFailure(res, failure.status, failure.code, failure.message);
  return failure !== null;
};
export const forwardRequestHeaders: typeof API.forwardRequestHeaders = (headers, host, credential) => requestHeaders(headers, host, credential, isForwardingHeader);
export const readRequestBody: typeof API.readRequestBody = (req, cap) => collectCapped(req, cap, () => req.resume());

export const createStreamAgents: typeof API.createStreamAgents = ({ connect, host, freeSocketTimeoutMs = FREE_SOCKET_TIMEOUT_MS }) => {
  const agents = new Map<string, http.Agent>();
  return {
    agentFor(id: string) {
      const known = agents.get(id);
      if (known) return known;
      const agent = Object.assign(new http.Agent({ keepAlive: true, maxSockets: 8, timeout: freeSocketTimeoutMs }), {
        createConnection(_options: http.ClientRequestArgs, callback: Connected) {
          connect(id).then(stream => callback(null, stream), error => callback(error));
        },
      });
      agents.set(id, agent);
      return agent;
    },
    hostFor: host,
    close() {
      for (const agent of agents.values()) agent.destroy();
      agents.clear();
    },
  };
};

const hasBody = (req: IncomingMessage) => 'content-length' in req.headers || 'transfer-encoding' in req.headers;
const adapted = (text: string, adapt: NonNullable<API.ForwardOptions['adaptJson']>) => {
  try { return JSON.stringify(adapt(JSON.parse(text))); } catch { return text; }
};

function pipeEvents(body: Readable, res: Response, allows?: () => boolean) {
  const abort = new AbortController();
  let queue = Promise.resolve(true);
  const finish = () => { if (!res.writableEnded) res.end(); };
  function stop() {
    abort.abort();
    body.destroy();
    finish();
  }
  res.setHeader('cache-control', 'no-cache');
  res.setHeader('connection', 'keep-alive');
  res.setHeader('x-accel-buffering', 'no');
  res.flushHeaders?.();
  res.socket?.setNoDelay?.(true);
  res.on('close', stop);
  body.on('data', (chunk: Buffer) => {
    queue = queue.then(open => open && allows?.() !== false && writeSseChunkWithBackpressure(res, chunk, abort.signal)).catch(() => false);
    void queue.then(open => { if (!open) stop(); });
  });
  for (const event of ['end', 'error']) body.on(event, () => void queue.then(finish));
}

export const createUpstreamForwarder: typeof API.createUpstreamForwarder = ({ connections = null, requester = null, auth, policy, logger = console }) => {
  function pool() {
    if (!connections) throw new TypeError('This forwarder sends through a request function and has no agents');
    return connections;
  }
  const refuse = (res: Response, failure: UpstreamFailure) => answerFailure(res, failure.status, failure.code, failure.message);
  function report<Failure>(res: Response, id: string, action: string, error: Failure) {
    const failure = policy.describeFailure(error);
    logger.warn?.(`${policy.logTag} ${action} ${policy.name(id)} failed: ${failure.code}`);
    refuse(res, failure);
  }

  async function deliver({ status, headers, body, accepted }: Answer, res: Response, path: string, { adaptJson, rewriteAnswer }: API.ForwardOptions): Promise<Outcome> {
    if (res.destroyed) { body.destroy(); return 'done'; }
    if (status === 401 && !accepted) {
      return new Promise(resolve => {
        for (const event of ['end', 'error']) body.on(event, () => resolve('unauthorized'));
        body.resume();
      });
    }
    if (status >= 300 && status < 400 && status !== 304) {
      body.resume();
      throw policy.errors.redirected();
    }
    const type = String(headers['content-type'] ?? '').trim();
    const succeeded = status >= 200 && status < 300;
    const start = () => {
      try {
        res.status(status);
        answerHeaders(headers, res, path, type);
      } catch (error) {
        body.destroy();
        throw error;
      }
    };
    if (adaptJson && succeeded && /^application\/json\b/i.test(type)) {
      const raw = await collectCapped(body, MAX_ADAPTED_ANSWER_BYTES, () => body.destroy());
      if (!raw) throw policy.errors.tooLarge?.() ?? new Error('The answer is larger than the host adapts');
      const text = adapted(raw.toString('utf8'), adaptJson);
      if (res.destroyed) return 'done';
      start();
      res.removeHeader('content-length');
      res.end(text);
      return 'done';
    }
    start();
    if (rewriteAnswer && succeeded && /^application\/(?:json|x-ndjson)\b/i.test(type)) {
      res.removeHeader('content-length');
      pipeline(body, rewriteAnswer(), res, () => {});
    } else if (type.toLowerCase().includes('text/event-stream')) pipeEvents(body, res, policy.eventStreamGuard?.(path));
    else pipeline(body, res, () => {});
    return 'done';
  }

  function prepare(req: Request, hostFor: (id: string) => string, { id, credential, options }: Target) {
    const replaced = options.body ?? null;
    if (!replaced && hasBody(req) && req.readableEnded) throw policy.errors.bodyConsumed();
    const headers = forwardRequestHeaders(req.headers, hostFor(id), credential);
    if (replaced) {
      headers['content-length'] = String(replaced.length);
      delete headers['transfer-encoding'];
    }
    return { headers, body: replaced ?? (hasBody(req) ? req : null) };
  }

  const byAgent = (req: Request, res: Response, target: Target) => new Promise<Outcome>((resolve, reject) => {
    const { id, path, search, options } = target;
    const agents = pool();
    const { headers, body } = prepare(req, key => agents.hostFor(key), target);
    const upstream = http.request({ agent: agents.agentFor(id), joinDuplicateHeaders: true, method: req.method, path: `${path}${search}`, headers });
    res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });
    upstream.on('response', (answer: API.InsideResponse) => {
      deliver({ status: answer.statusCode, headers: answer.headers, body: answer }, res, path, options).then(resolve, reject);
    });
    upstream.on('error', error => { if (res.destroyed) resolve('done'); else reject(error); });
    if (body && !Buffer.isBuffer(body)) {
      body.pipe(upstream);
      body.on('error', () => upstream.destroy());
    } else upstream.end(body ?? undefined);
  });

  function boundedRead(res: Response, timeoutMs: number) {
    const gone = new AbortController();
    res.on('close', () => { if (!res.writableFinished) gone.abort(); });
    return AbortSignal.any([gone.signal, AbortSignal.timeout(timeoutMs)]);
  }

  const byRequest = (sender: UpstreamRequester, req: Request, res: Response, target: Target) => new Promise<Outcome>((resolve, reject) => {
    const { id, path, search, credential, options } = target;
    const request = { method: req.method ?? 'GET', path: `${path}${search}`, ...prepare(req, key => sender.hostFor(key), target) };
    const signal = options.timeoutMs ? boundedRead(res, options.timeoutMs) : undefined;
    signal?.addEventListener('abort', () => { if (res.destroyed) resolve('done'); else reject(policy.errors.timedOut()); }, { once: true });
    async function exchange(): Promise<Outcome> {
      const { status, headers, body } = await sender.request(id, signal ? { ...request, signal } : request);
      if (signal?.aborted) {
        body.on('error', () => {});
        body.destroy();
        return 'done';
      }
      signal?.addEventListener('abort', () => body.destroy(), { once: true });
      let accepted = false;
      try {
        accepted = status === 401 && Boolean(await auth.accepts?.(id, credential));
      } catch (error) {
        body.destroy();
        throw error;
      }
      return deliver({ status, headers, body, accepted }, res, path, options);
    }
    exchange().then(resolve, error => {
      if (res.destroyed) resolve('done');
      else reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
  const send = (req: Request, res: Response, target: Target) => requester ? byRequest(requester, req, res, target) : byAgent(req, res, target);

  return {
    async forward(req, res, id, path, search, options = {}) {
      if (!await policy.isKnown(id)) { refuse(res, policy.notFound); return; }
      let credential: OutgoingHttpHeaders;
      try {
        credential = await auth.headersFor(id);
      } catch (error) {
        report(res, id, 'login to', error);
        return;
      }
      const sendsBody = hasBody(req) || Boolean(options.body);
      const target = { id, path, search, credential, options };
      try {
        const outcome = await send(req, res, target).catch(error => {
          if (!mayRetry(policy, error, sendsBody, res)) throw error;
          return send(req, res, target);
        });
        if (outcome === 'done') return;
        const renewed = await auth.renew(id);
        if (sendsBody) { refuse(res, policy.sessionExpired); return; }
        if (await send(req, res, { ...target, credential: renewed }) === 'unauthorized') throw policy.errors.renewedRefused();
      } catch (error) {
        report(res, id, 'request to', error);
      }
    },
    async requestInside(id, { method = 'GET', path, headers = {}, body = null, timeoutMs = 0 }) {
      if (!await policy.isKnown(id)) throw policy.errors.notFound(id);
      const agents = pool();
      const once = (credential: OutgoingHttpHeaders) => new Promise<API.InsideResponse>((resolve, reject) => {
        const request = http.request({
          agent: agents.agentFor(id), method, path, ...(timeoutMs > 0 && { timeout: timeoutMs }),
          headers: { ...headers, host: agents.hostFor(id), ...credential, 'accept-encoding': 'identity' },
        });
        if (timeoutMs > 0) request.on('timeout', () => request.destroy(policy.errors.timedOut()));
        else request.setTimeout(0);
        request.on('response', resolve);
        request.on('error', reject);
        request.end(body ?? undefined);
      });
      const attempt = async () => once(await auth.headersFor(id));
      const response = await attempt().catch(error => {
        if (!policy.isStaleStream(error)) throw error;
        return attempt();
      });
      if (response.statusCode !== 401) return response;
      response.resume();
      const again = await once(await auth.renew(id));
      if (again.statusCode !== 401) return again;
      again.resume();
      throw policy.errors.renewedRefused();
    },
    close() {
      connections?.close();
      requester?.close();
      auth.close();
    },
  };
};
