import http from 'node:http';
import { binding } from '../../native.js';
import { isJsonObject } from '../event-stream/guards.js';
import { INSECURE_SECRET_ANSWER_ERROR, carriesSecretValue } from '../openchamber-control/secret-request.js';
import { isSecureOrLocalConnection } from '../security/client-address.js';
import {
  answerFailure, createStreamAgents, createUpstreamForwarder, forwardRequestHeaders as forwardHeaders, readRequestBody,
  refuseRepeatedDirectoryHeader, requestedDirectories, stripCredentialQuery,
} from '../upstreams/forwarder.js';
import { isSpaceDirectory, isUnderDirectory, normalizeRemoteDirectory, spaceIdOfSpaceDirectory } from '../upstreams/remote-directory.js';
import { SpaceError, spaceErrorProperty as field } from './errors.js';
import { parseJson } from './json.js';
import { isSpaceId } from './labels.js';
import { SPACE_SERVER_HOST, SPACE_SERVER_PORT, spaceWorkPath } from './layout.js';
import type { JsonValue } from '../event-stream/contracts.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { UpstreamConnections, UpstreamFailure, UpstreamPolicy } from '../upstreams/contracts.js';
import type * as Api from '../../../contracts/lib/spaces/dispatcher.js';
export type { SpaceDispatcherTransport, SpaceDispatcherOptions, SpaceRoute, SpaceFailure } from '../../../contracts/lib/spaces/dispatcher.js';
export { isSpaceDirectory, requestedDirectories };

type KnownSpaces = { ids: Set<unknown>; failure: unknown; readAt: number };
type Dispatcher = ReturnType<typeof Api.createSpaceDispatcher>;
const address = `${SPACE_SERVER_HOST}:${SPACE_SERVER_PORT}`;
const missing = { status: 404, code: 'space_not_found', message: 'There is no such space.' };
const failureFor = binding<<Code>(code: Code, message: string) => UpstreamFailure>('isolated.dispatchFailure');
const cookieIn = binding<(header: string | undefined) => { cookie: string; ttlMs: number } | null>('isolated.sessionCookie');
const spaceRoute = binding<typeof Api.parseSpaceRoute>('isolated.spaceRoute');
const pathRule = binding<typeof Api.classifySpacePath>('isolated.pathRule');
export const parseSpaceRoute: typeof Api.parseSpaceRoute = pathname => spaceRoute(pathname);
export const classifySpacePath: typeof Api.classifySpacePath = pathname => pathRule(pathname);
export const isDirectoryOfSpace: typeof Api.isDirectoryOfSpace = (value, id) => {
  const directory = normalizeRemoteDirectory(value);
  return directory !== null && isUnderDirectory(directory, spaceWorkPath(id));
};
export const spaceRouteOf: typeof Api.spaceRouteOf = (req, url) => {
  const route = parseSpaceRoute(url.pathname);
  if (route || !url.pathname.toLowerCase().startsWith('/api/')) return route;
  const directory = requestedDirectories(req, url).find(isSpaceDirectory);
  return directory === undefined ? null : { spaceId: spaceIdOfSpaceDirectory(directory), path: url.pathname };
};
export const isSpaceRequest: typeof Api.isSpaceRequest = req =>
  spaceRouteOf(req, new URL(String(req.originalUrl ?? req.url), 'http://localhost')) !== null;
export const describeFailure: typeof Api.describeFailure = error => {
  const known = error instanceof SpaceError;
  const text = String(field(error, 'message') ?? (known ? '' : error ?? '')).replace(/\s+/g, ' ').trim().slice(0, 300);
  return failureFor(known ? field(error, 'code') : null, text);
};
export const forwardRequestHeaders: typeof Api.forwardRequestHeaders = (headers, cookie) => forwardHeaders(headers, address, { cookie });

function createSessions(transport: Api.SpaceDispatcherTransport, connections: UpstreamConnections, now: () => number) {
  const tokens = new Map<string, string>();
  const sessions = new Map<string, { cookie: string; renewAt: number }>();
  const logins = new Map<string, Promise<string>>();
  async function attempt(id: string, fresh: boolean) {
    const password = (fresh ? undefined : tokens.get(id)) ?? await transport.readToken(id);
    tokens.set(id, password);
    const body = JSON.stringify({ password });
    const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
      const request = http.request({ agent: connections.agentFor(id), method: 'POST', path: '/auth/session', timeout: 30000, headers: {
        'content-type': 'application/json', host: address, 'accept-encoding': 'identity', 'content-length': String(Buffer.byteLength(body)),
      } }, answer => {
        answer.on('end', () => resolve(answer)).on('error', reject);
        answer.resume();
      });
      request.on('timeout', () => request.destroy(new SpaceError('space_login_failed', 'The server inside the space did not answer the login in time')));
      request.on('error', reject);
      request.end(body);
    });
    return { status: response.statusCode, session: response.statusCode === 200 ? cookieIn(response.headers['set-cookie']?.[0]) : null };
  }
  async function signIn(id: string, fresh: boolean) {
    let answer = await attempt(id, fresh);
    if (!answer.session && !fresh) answer = await attempt(id, true);
    if (!answer.session) throw new SpaceError('space_login_failed', `The server inside the space did not accept the space's token (status ${answer.status})`);
    const { cookie, ttlMs } = answer.session;
    sessions.set(id, { cookie, renewAt: now() + ttlMs * 0.9 });
    return cookie;
  }
  function logIn(id: string, fresh: boolean) {
    let login = logins.get(id);
    if (!login) {
      login = signIn(id, fresh).finally(() => logins.delete(id));
      logins.set(id, login);
    }
    return login;
  }
  return {
    async cookieFor(id: string) {
      const session = sessions.get(id);
      return session && now() < session.renewAt ? session.cookie : logIn(id, false);
    },
    renew(id: string) { sessions.delete(id); return logIn(id, true); },
    clear() { sessions.clear(); tokens.clear(); },
  };
}

export const createSpaceDispatcher: typeof Api.createSpaceDispatcher = ({ transport, now = Date.now, logger = console, freeSocketTimeoutMs }) => {
  let known: KnownSpaces = { ids: new Set(), failure: null, readAt: -Infinity };
  let listing: Promise<void> | undefined;
  const isKnownSpace: Dispatcher['spaceSessions']['isKnownSpace'] = async id => {
    const age = now() - known.readAt;
    if (age >= 2000 || (age >= 500 && !known.ids.has(id))) {
      listing ??= transport.listSpaceIds()
        .then(({ ids, failure }) => { known = { ids: new Set(ids), failure, readAt: now() }; })
        .finally(() => { listing = undefined; });
      await listing;
    }
    if (known.ids.has(id)) return true;
    if (known.failure) throw known.failure;
    return false;
  };
  const connections = createStreamAgents({ connect: id => transport.connect(id), host: () => address, freeSocketTimeoutMs });
  const sessions = createSessions(transport, connections, now);
  const policy = {
    logTag: '[spaces]', name: id => `space ${id}`, isKnown: isKnownSpace, notFound: missing, describeFailure,
    isStaleStream: error => field(error, 'code') === 'command_stream_failed',
    errors: {
      notFound: id => new SpaceError('space_not_found', `There is no space ${id}`),
      bodyConsumed: () => new SpaceError('space_request_body_consumed', 'The body of this request was read on the host before the dispatcher saw it'),
      redirected: () => new SpaceError('space_redirected', 'The server inside the space answered with a redirect, which is not followed'),
      renewedRefused: () => new SpaceError('space_login_failed', 'The server inside the space refused a session it had just issued'),
      timedOut: () => new SpaceError('space_unreachable', 'The server inside the space did not answer in time'),
    },
    sessionExpired: { status: 503, code: 'space_session_expired', message: 'The session with the server inside the space had expired and was renewed. Send the request again.' },
  } satisfies UpstreamPolicy;
  const forwarder = createUpstreamForwarder({ connections, policy, logger, auth: {
    headersFor: async id => ({ cookie: await sessions.cookieFor(id) }),
    renew: async id => ({ cookie: await sessions.renew(id) }),
    close: sessions.clear,
  } });

  async function forwardSecretAnswer(req: Request, res: Response, { spaceId, path }: Api.SpaceRoute, search: string) {
    if (req.readableEnded) throw policy.errors.bodyConsumed();
    const raw = await readRequestBody(req, 524288);
    if (raw === null) return answerFailure(res, 413, 'body_too_large', 'This secret answer is larger than the host reads.');
    let answer: JsonValue = null;
    try { answer = parseJson(raw.toString('utf8')); } catch { answer = null; }
    if (!isJsonObject(answer)) return answerFailure(res, 400, 'invalid_body', 'This secret answer is not a JSON object.');
    if (carriesSecretValue(answer)) return answerFailure(res, 403, 'insecure_connection', INSECURE_SECRET_ANSWER_ERROR);
    req.headers['content-type'] = 'application/json';
    delete req.headers['content-encoding'];
    await forwarder.forward(req, res, spaceId, path, search, { body: Buffer.from(JSON.stringify(answer)) });
  }

  const middleware: Dispatcher['middleware'] = (req, res, next) => {
    const url = new URL(req.originalUrl ?? req.url, 'http://localhost');
    if (refuseRepeatedDirectoryHeader(req, res, url.pathname)) return;
    const route = spaceRouteOf(req, url);
    if (!route) { next(); return; }
    const { spaceId, path } = route;
    if (!isSpaceId(spaceId)) return answerFailure(res, missing.status, missing.code, missing.message);
    const rule = classifySpacePath(path);
    if (rule !== null) return answerFailure(res, 403, rule === 'host_only' ? 'host_only_route' : rule, rule === 'host_only'
      ? 'This route exists on the host only and is not forwarded to a space.' : 'This action does not cross the boundary of an isolated space.');
    if (!requestedDirectories(req, url).every(directory => isDirectoryOfSpace(directory, spaceId))) {
      return answerFailure(res, 400, 'directory_outside_space', `A request to space ${spaceId} may name a directory under ${spaceWorkPath(spaceId)} only.`);
    }
    stripCredentialQuery(url);
    const guarded = req.method === 'POST' && /^\/api\/openchamber\/secret\/answer\/?$/i.test(path) && !isSecureOrLocalConnection(req);
    (guarded ? forwardSecretAnswer(req, res, route, url.search) : forwarder.forward(req, res, spaceId, path, url.search)).catch(error => {
      const { status, code, message } = describeFailure(error);
      answerFailure(res, status, code, message);
    });
  };
  return {
    middleware,
    validateDirectoryHeaders: (req, res, next) => { if (!refuseRepeatedDirectoryHeader(req, res, req.path)) next(); },
    close: forwarder.close, isSpaceDirectory, isSpaceRequest, requestInside: forwarder.requestInside,
    spaceSessions: { isKnownSpace, cookieFor: sessions.cookieFor, renew: sessions.renew },
  };
};
