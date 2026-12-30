
import http from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import type { Duplex } from 'node:stream';

import type { JsonValue } from '../event-stream/contracts.js';
import { isJsonObject } from '../event-stream/guards.js';
import { carriesSecretValue, INSECURE_SECRET_ANSWER_ERROR } from '../openchamber-control/secret-request.js';
import { isSecureOrLocalConnection } from '../security/client-address.js';
import type { Request, RequestHandler, Response } from '../shared/http-contracts.js';
import type { UpstreamAuth, UpstreamConnections, UpstreamFailure, UpstreamPolicy } from '../upstreams/contracts.js';
import {
  answerFailure,
  createStreamAgents,
  createUpstreamForwarder,
  forwardRequestHeaders as forwardUpstreamRequestHeaders,
  readRequestBody,
  refuseRepeatedDirectoryHeader,
  requestedDirectories,
  stripCredentialQuery,
} from '../upstreams/forwarder.js';
import { isSpaceDirectory, isUnderDirectory, normalizeRemoteDirectory, spaceIdOfSpaceDirectory } from '../upstreams/remote-directory.js';
import { SpaceError, spaceErrorProperty } from './errors.js';
import { parseJson } from './json.js';
import { isSpaceId } from './labels.js';
import { SPACE_SERVER_HOST, SPACE_SERVER_PORT, spaceWorkPath } from './layout.js';

export { requestedDirectories };

export interface SpaceDispatcherTransport {
  listSpaceIds(): Promise<{ ids: unknown[]; failure: unknown }>;
  connect(spaceId: string): Promise<Duplex>;
  readToken(spaceId: string): Promise<string>;
}

export interface SpaceDispatcherOptions {
  transport: SpaceDispatcherTransport;
  now?: (() => number) | undefined;
  logger?: { warn?: (message: string) => void };
  freeSocketTimeoutMs?: number | undefined;
}

type DirectoryValue = string | string[];
type DirectoryRequest = Pick<IncomingMessage, 'headers'> & Partial<Pick<IncomingMessage, 'rawHeaders'>>;
type RouteRequest = DirectoryRequest & Pick<IncomingMessage, 'url'> & { originalUrl?: string };

export interface SpaceRoute {
  spaceId: string;
  path: string;
}

export type SpaceFailure = UpstreamFailure;

interface Session {
  cookie: string;
  renewAt: number;
}

interface KnownSpaces {
  ids: Set<unknown>;
  failure: unknown;
  readAt: number;
}

const SPACE_ROUTE_PREFIX = '/api/spaces/';
const SPACE_SERVER_ADDRESS = `${SPACE_SERVER_HOST}:${SPACE_SERVER_PORT}`;

const LIST_TTL_MS = 2_000;
const LIST_MISS_RETRY_MS = 500;

const SESSION_RENEW_FRACTION = 0.9;
const DEFAULT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const LOGIN_TIMEOUT_MS = 30_000;

const ERROR_TEXT_CHARACTERS = 300;

const HOST_ONLY_ROUTES = Object.freeze([
  '/api/appearance',
  '/api/provider',
  '/api/providers',
  '/api/integration',
  '/api/credential',
  '/api/auth',
  '/api/config/settings',
  '/api/environment',
  '/api/config/themes',
  '/api/themes',
  '/api/github',
  '/api/linear',
  '/api/tracker',
  '/api/voice',
  '/api/tts',
  '/api/dictation',
  '/api/guests',
  '/api/projects',
  '/api/client-auth',
  '/api/system',
  '/api/push',
  '/api/notifications',
  '/api/openchamber/tunnel',
]);

const REFUSED_ACROSS_BOUNDARY_ROUTES = Object.freeze([
  '/api/git/worktrees',
  '/api/git/worktree-type',
  '/api/git/integrate',
  '/api/git/project-worktrees',
  '/api/fs/preview',
  '/api/fs/serve',
  '/api/preview/proxy',
]);
const SESSION_MOVE_ROUTE = /^\/api\/session\/[^/]+\/move(?:\/|$)/;
const SECRET_ANSWER_ROUTE = /^\/api\/openchamber\/secret\/answer\/?$/i;
const SECRET_ANSWER_MAX_BYTES = 512 * 1024;

export function parseSpaceRoute(pathname: string): SpaceRoute | null {
  if (!pathname.toLowerCase().startsWith(SPACE_ROUTE_PREFIX)) {
    return null;
  }
  const rest = pathname.slice(SPACE_ROUTE_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) {
    return null;
  }
  return { spaceId: rest.slice(0, slash), path: `/api${rest.slice(slash)}` };
}

export { isSpaceDirectory };

export const isDirectoryOfSpace = (value: DirectoryValue, spaceId: string) => {
  const directory = normalizeRemoteDirectory(value);
  return directory !== null && isUnderDirectory(directory, spaceWorkPath(spaceId));
};

const matchesRoute = (pathname: string, route: string) => pathname === route || pathname.startsWith(`${route}/`);

export function classifySpacePath(pathname: string) {
  const lower = pathname.toLowerCase();
  if (HOST_ONLY_ROUTES.some((route) => matchesRoute(lower, route))) return 'host_only';
  if (REFUSED_ACROSS_BOUNDARY_ROUTES.some((route) => matchesRoute(lower, route)) || SESSION_MOVE_ROUTE.test(lower)) {
    return 'refused_across_boundary';
  }
  return null;
}

export function spaceRouteOf(req: DirectoryRequest, url: URL): SpaceRoute | null {
  const prefixed = parseSpaceRoute(url.pathname);
  if (prefixed) return prefixed;
  if (!url.pathname.toLowerCase().startsWith('/api/')) return null;
  const named = requestedDirectories(req, url).find(isSpaceDirectory);
  return named === undefined ? null : { spaceId: spaceIdOfSpaceDirectory(named), path: url.pathname };
}

export const isSpaceRequest = (req: RouteRequest) => spaceRouteOf(req, new URL(String(req.originalUrl ?? req.url), 'http://localhost')) !== null;

const shortText = <Text,>(text: Text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, ERROR_TEXT_CHARACTERS);

export const describeFailure = <Failure,>(error: Failure): SpaceFailure => {
  const code = error instanceof SpaceError ? spaceErrorProperty(error, 'code') : null;
  switch (code) {
    case 'space_not_found':
    case 'space_not_ours':
    case 'invalid_space_id':
      return { status: 404, code: 'space_not_found', message: 'There is no such space.' };
    case 'space_not_running':
    case 'space_move_unfinished':
    case 'place_unreachable':
      return { status: 503, code, message: shortText(spaceErrorProperty(error, 'message')) };
    case 'space_token_unreadable':
    case 'space_setup_failed':
    case 'space_login_failed':
      return { status: 502, code, message: shortText(spaceErrorProperty(error, 'message')) };
    case 'space_request_body_consumed':
      return { status: 500, code, message: shortText(spaceErrorProperty(error, 'message')) };
    case 'space_redirected':
      return { status: 502, code, message: shortText(spaceErrorProperty(error, 'message')) };
    default:
      return { status: 502, code: 'space_unreachable', message: `The server inside the space could not be reached: ${shortText(spaceErrorProperty(error, 'message') ?? error)}` };
  }
};

const parseSetCookie = (header: string[] | undefined) => {
  const line = header?.[0] ?? '';
  if (line.length === 0) return null;
  const [pair = '', ...attributes] = line.split(';');
  const equals = pair.indexOf('=');
  if (equals <= 0) return null;
  let ttlMs = DEFAULT_SESSION_TTL_MS;
  for (const attribute of attributes) {
    const [name = '', value] = attribute.trim().split('=');
    if (name.toLowerCase() === 'max-age' && /^\d+$/.test(value ?? '')) ttlMs = Number(value) * 1000;
  }
  return { cookie: pair.trim(), ttlMs };
};

export const forwardRequestHeaders = (requestHeaders: IncomingHttpHeaders, cookie: string) => forwardUpstreamRequestHeaders(requestHeaders, SPACE_SERVER_ADDRESS, { cookie });

function createSpaceSessions({ transport, connections, now }: { transport: SpaceDispatcherTransport; connections: UpstreamConnections; now: () => number }) {
  const tokens = new Map<string, string>();
  const sessions = new Map<string, Session>();
  const logins = new Map<string, Promise<string>>();

  const tokenFor = async (spaceId: string, fresh: boolean) => {
    const cached = tokens.get(spaceId);
    if (!fresh && cached !== undefined) return cached;
    const token = await transport.readToken(spaceId);
    tokens.set(spaceId, token);
    return token;
  };

  const sendInside = (spaceId: string, { method, path: requestPath, headers, body }: { method: string; path: string; headers: OutgoingHttpHeaders; body: string }) => new Promise<{ status: number | undefined; headers: IncomingHttpHeaders }>((resolve, reject) => {
    const request = http.request({
      agent: connections.agentFor(spaceId),
      method,
      path: requestPath,
      timeout: LOGIN_TIMEOUT_MS,
      headers: { ...headers, host: SPACE_SERVER_ADDRESS, 'accept-encoding': 'identity', 'content-length': String(Buffer.byteLength(body)) },
    }, (response) => {
      response.resume();
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers }));
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new SpaceError('space_login_failed', 'The server inside the space did not answer the login in time')));
    request.on('error', reject);
    request.end(body);
  });

  const attemptLogin = async (spaceId: string, fresh: boolean) => {
    const token = await tokenFor(spaceId, fresh);
    const response = await sendInside(spaceId, {
      method: 'POST',
      path: '/auth/session',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: token }),
    });
    const session = response.status === 200 ? parseSetCookie(response.headers['set-cookie']) : null;
    return session ? { session, status: response.status } : { session: null, status: response.status };
  };

  const logIn = (spaceId: string, { fresh }: { fresh: boolean }) => {
    const pending = logins.get(spaceId);
    if (pending !== undefined) return pending;
    const login = (async () => {
      let attempt = await attemptLogin(spaceId, fresh);
      if (!attempt.session && !fresh) {
        tokens.delete(spaceId);
        attempt = await attemptLogin(spaceId, true);
      }
      if (!attempt.session) {
        throw new SpaceError('space_login_failed', `The server inside the space did not accept the space's token (status ${attempt.status})`);
      }
      sessions.set(spaceId, { cookie: attempt.session.cookie, renewAt: now() + attempt.session.ttlMs * SESSION_RENEW_FRACTION });
      return attempt.session.cookie;
    })().finally(() => logins.delete(spaceId));
    logins.set(spaceId, login);
    return login;
  };

  const cookieFor = async (spaceId: string) => {
    const session = sessions.get(spaceId);
    if (session && now() < session.renewAt) return session.cookie;
    return logIn(spaceId, { fresh: false });
  };

  const renew = (spaceId: string) => {
    sessions.delete(spaceId);
    return logIn(spaceId, { fresh: true });
  };

  const auth: UpstreamAuth = {
    headersFor: async (spaceId) => ({ cookie: await cookieFor(spaceId) }),
    renew: async (spaceId) => ({ cookie: await renew(spaceId) }),
    close: () => {
      sessions.clear();
      tokens.clear();
    },
  };

  return { auth, cookieFor, renew };
}

export function createSpaceDispatcher({ transport, now = Date.now, logger = console, freeSocketTimeoutMs }: SpaceDispatcherOptions) {
  let known: KnownSpaces = { ids: new Set(), failure: null, readAt: -Infinity };
  let listing: Promise<void> | null = null;

  const readSpaceIds = async () => {
    if (!listing) {
      listing = transport.listSpaceIds()
        .then(({ ids, failure }) => { known = { ids: new Set(ids), failure, readAt: now() }; })
        .finally(() => { listing = null; });
    }
    await listing;
  };

  const isKnownSpace = async (spaceId: string) => {
    const age = now() - known.readAt;
    if (age >= LIST_TTL_MS || (!known.ids.has(spaceId) && age >= LIST_MISS_RETRY_MS)) {
      await readSpaceIds();
    }
    if (known.ids.has(spaceId)) return true;
    if (known.failure) throw known.failure;
    return false;
  };

  const connections = createStreamAgents({ connect: (spaceId) => transport.connect(spaceId), host: () => SPACE_SERVER_ADDRESS, freeSocketTimeoutMs });
  const sessions = createSpaceSessions({ transport, connections, now });

  const policy: UpstreamPolicy = {
    logTag: '[spaces]',
    name: (spaceId) => `space ${spaceId}`,
    isKnown: isKnownSpace,
    notFound: { status: 404, code: 'space_not_found', message: 'There is no such space.' },
    describeFailure,
    isStaleStream: (error) => spaceErrorProperty(error, 'code') === 'command_stream_failed',
    errors: {
      notFound: (spaceId) => new SpaceError('space_not_found', `There is no space ${spaceId}`),
      bodyConsumed: () => new SpaceError('space_request_body_consumed', 'The body of this request was read on the host before the dispatcher saw it'),
      redirected: () => new SpaceError('space_redirected', 'The server inside the space answered with a redirect, which is not followed'),
      renewedRefused: () => new SpaceError('space_login_failed', 'The server inside the space refused a session it had just issued'),
      timedOut: () => new SpaceError('space_unreachable', 'The server inside the space did not answer in time'),
    },
    sessionExpired: { status: 503, code: 'space_session_expired', message: 'The session with the server inside the space had expired and was renewed. Send the request again.' },
  };

  const forwarder = createUpstreamForwarder({ connections, auth: sessions.auth, policy, logger });

  const forwardSecretAnswerWithoutValue = async (req: Request, res: Response, spaceId: string, innerPath: string, search: string) => {
    if (req.readableEnded) throw policy.errors.bodyConsumed();
    const raw = await readRequestBody(req, SECRET_ANSWER_MAX_BYTES);
    if (raw === null) {
      answerFailure(res, 413, 'body_too_large', 'This secret answer is larger than the host reads.');
      return;
    }
    let answer: JsonValue;
    try {
      answer = parseJson(raw.toString('utf8'));
    } catch {
      answer = null;
    }
    if (!isJsonObject(answer)) {
      answerFailure(res, 400, 'invalid_body', 'This secret answer is not a JSON object.');
      return;
    }
    if (carriesSecretValue(answer)) {
      answerFailure(res, 403, 'insecure_connection', INSECURE_SECRET_ANSWER_ERROR);
      return;
    }
    req.headers['content-type'] = 'application/json';
    delete req.headers['content-encoding'];
    await forwarder.forward(req, res, spaceId, innerPath, search, { body: Buffer.from(JSON.stringify(answer), 'utf8') });
  };

  const validateDirectoryHeaders: RequestHandler = (req, res, next) => {
    if (!refuseRepeatedDirectoryHeader(req, res, req.path)) next();
  };

  const middleware: RequestHandler = (req, res, next) => {
    const url = new URL(req.originalUrl ?? req.url, 'http://localhost');
    if (refuseRepeatedDirectoryHeader(req, res, url.pathname)) return;
    const route = spaceRouteOf(req, url);
    if (!route) {
      next();
      return;
    }
    if (!isSpaceId(route.spaceId)) {
      answerFailure(res, 404, 'space_not_found', 'There is no such space.');
      return;
    }
    const rule = classifySpacePath(route.path);
    if (rule === 'host_only') {
      answerFailure(res, 403, 'host_only_route', 'This route exists on the host only and is not forwarded to a space.');
      return;
    }
    if (rule === 'refused_across_boundary') {
      answerFailure(res, 403, 'refused_across_boundary', 'This action does not cross the boundary of an isolated space.');
      return;
    }
    if (requestedDirectories(req, url).some((directory) => !isDirectoryOfSpace(directory, route.spaceId))) {
      answerFailure(res, 400, 'directory_outside_space', `A request to space ${route.spaceId} may name a directory under ${spaceWorkPath(route.spaceId)} only.`);
      return;
    }
    stripCredentialQuery(url);
    const forwarding = req.method === 'POST' && SECRET_ANSWER_ROUTE.test(route.path) && !isSecureOrLocalConnection(req)
      ? forwardSecretAnswerWithoutValue(req, res, route.spaceId, route.path, url.search)
      : forwarder.forward(req, res, route.spaceId, route.path, url.search);
    forwarding.catch((error) => {
      const failure = describeFailure(error);
      answerFailure(res, failure.status, failure.code, failure.message);
    });
  };

  const spaceSessions = {
    isKnownSpace,
    cookieFor: sessions.cookieFor,
    renew: sessions.renew,
  };

  return {
    middleware,
    validateDirectoryHeaders,
    close: forwarder.close,
    isSpaceDirectory,
    isSpaceRequest,
    requestInside: forwarder.requestInside,
    spaceSessions,
  };
}
