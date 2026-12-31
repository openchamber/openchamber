import { createProxyMiddleware } from 'http-proxy-middleware';
import { binding } from '../../native.js';
import { failureClass, failureText, isAbort, isTimeout, logFailure, reason, sendFailure } from '../../proxy-failure.js';
import { applyForwardProxyResponseHeaders, collectForwardProxyHeaders, PROXY_REQUEST_HEADERS_TO_STRIP,
  shouldForwardProxyResponseHeader } from '../../proxy-headers.js';
import { agentPool, bodyReplay, namedDirectories, normalizeForwardedDirectoryHeaders, targetReader } from '../../proxy-request.js';
import { applyOwnedArchiveState, sanitizeSessionListPayload } from '../../proxy-sessions.js';
import { createSseForwarder } from '../../proxy-stream.js';
import { DEFAULT_UPSTREAM_STALL_TIMEOUT_MS } from '../event-stream/upstream-reader.js';
import { getWorktreeBootstrapStatus, waitForWorktreeRemoval } from '../git/service.js';
import { withUnreadBaseline } from '../openchamber-sessions/unread-baseline.js';
import { OPENCODE_TRUST_ROUTE, isGlobalRead, readMoveDestination, sessionMoveOf } from '../opencode-trust/index.js';
import { createSessionDirectoryResolver } from '../opencode-trust/session-directory.js';
import { withoutOwnOriginQuery } from '../upstreams/own-origin.js';
import { canonicalizeMoveBodyDirectory, createDirectoryQueryCanonicalizer, readCanonicalCreateBody } from './directory-canonicalization.js';
import { registerMessageRoutes } from './message-routes.js';
import { markRefusedPrompt } from './prompt-delivery.js';
import { createReadinessHold } from './readiness-hold.js';
import { planSessionPage, rootsOnlyWhenAsked, sessionListRecords, withoutCursorPastTheEnd } from './session-list-records.js';
import { applySettingsSdkScope } from './settings-sdk-scope.js';
import { readStoredSessionState, withStoredSessionState } from './stored-session-state.js';
import { createUpstreamReadSignal } from './upstream-read-signal.js';
import type * as API from '../../../contracts/lib/opencode/proxy.js';
import type { NextFunction, Request, Response } from '../shared/http-contracts.js';
export type * from '../../../contracts/lib/opencode/proxy.js';
export { createSseBoundaryTracker } from '../event-stream/sse-output.js';
export { createOpenCodeProxyAgent, normalizeForwardedDirectoryHeaders } from '../../proxy-request.js';
export { applyOwnedArchiveState, sanitizeSessionListItem, sanitizeSessionListPayload } from '../../proxy-sessions.js';
export { writeSseChunkWithBackpressure } from '../../stream-io.js';
export { createUpstreamReadSignal } from './upstream-read-signal.js';

type Bootstrap = Awaited<ReturnType<typeof getWorktreeBootstrapStatus>>;
interface Found { session: { id: string }; wrapped: boolean }
const inspect = binding<(folders: Bootstrap[]) => Bootstrap | true | null>('core.gatewayGate');
const findSession = binding<<T>(page: T) => Found | null>('core.gatewaySession');
const local = (url: string) => new URL(url, 'http://localhost');
const gone = (req: Request, res: Response) => res.destroyed || res.writableEnded || req.aborted;

async function optional<T>(read: (() => Promise<T>) | null, label: string, valid: (value: T) => boolean) {
  if (!read) return null;
  try {
    const value = await read();
    return valid(value) ? value : null;
  } catch (error) {
    console.warn(`[proxy] ${label} unavailable:`, reason(error));
    return null;
  }
}

export const registerOpenCodeProxy: typeof API.registerOpenCodeProxy = (app, deps) => {
  const { fs, chatsRoot = null, getSessionDirectoryCanonicalizer = null, getRuntime, getOpenCodeAuthHeaders, buildOpenCodeUrl,
    SSE_HEARTBEAT_INTERVAL_MS: heartbeatMs = 20_000, SSE_UPSTREAM_STALL_TIMEOUT_MS: stall = DEFAULT_UPSTREAM_STALL_TIMEOUT_MS,
    getSseUpstreamStallTimeoutMs: stallMs = () => stall, readWorktreeBootstrapStatus = getWorktreeBootstrapStatus,
    WORKTREE_READY_TIMEOUT_MS: readyMs = 300_000, waitForWorktreeRemovalToSettle: removal = waitForWorktreeRemoval,
    WORKTREE_REMOVAL_HOLD_MS: holdMs = 60_000, getArchivedSessions = null, getStoredSessionState = null, chatReplies,
    getUnreadBaseline = null, mergeSpaceSessionList: merge = null, machineAwareHostLimit = (limit: number) => limit,
    spaceEventHub = null, hiddenSessions = null, openCodeTrust = null, mcpOAuthSignIn = null, registerAccountActivation = null } = deps;
  if (app.get('opencodeProxyConfigured')) return;
  const { openCodePort } = getRuntime();
  console.log(openCodePort ? `Setting up proxy to OpenCode on port ${openCodePort}` : 'Setting up OpenCode API gate (OpenCode not started yet)');
  app.set('opencodeProxyConfigured', true);
  const requestMs = Number.isFinite(deps.LONG_REQUEST_TIMEOUT_MS) && deps.LONG_REQUEST_TIMEOUT_MS >= 0 ? deps.LONG_REQUEST_TIMEOUT_MS : 240_000;
  const sessionMs = deps.SESSION_UPSTREAM_TIMEOUT_MS ?? requestMs;
  const canonicalQuery = createDirectoryQueryCanonicalizer({ realpath: fs?.promises?.realpath?.bind(fs.promises) });
  const { read, replay } = bodyReplay();
  const target = targetReader({ getRuntime, buildOpenCodeUrl });

  async function ownedState() {
    const [archived, stored, unread] = await Promise.all([
      optional(getArchivedSessions, 'archive state', value => value instanceof Object),
      readStoredSessionState(getStoredSessionState),
      optional(getUnreadBaseline, 'unread baseline', value => Number.isSafeInteger(value)),
    ]);
    if (!archived && !stored && unread === null) return null;
    return <T>(row: T) => {
      const dated = archived ? applyOwnedArchiveState(row, archived) : row;
      const titled = stored ? withStoredSessionState(dated, stored) : dated;
      return unread === null ? titled : withUnreadBaseline(titled, unread);
    };
  }
  async function overlayList<T>(page: T) {
    const rows = sessionListRecords(page);
    const apply = rows && await ownedState();
    if (!rows || !apply) return page;
    const data = rows.map(row => apply(row));
    return Array.isArray(page) ? data : { ...page, data };
  }
  const statusOf = <E>(error: E) => isAbort(error) ? null : isTimeout(error) ? 504 : 503;
  function sessionReadFailed<E>(req: Request, res: Response, next: NextFunction, operation: string, error: E) {
    const status = statusOf(error);
    if (status === null) return;
    logFailure(req, operation, error, status === 504);
    if (res.headersSent) next(error);
    else res.status(status).json({ error: failureText(status) });
  }
  async function fetchSessionListPayload(path: string, { req, signal = null }: { req: Request; signal?: AbortSignal | null }) {
    const headers = { ...normalizeForwardedDirectoryHeaders(collectForwardProxyHeaders(req.headers, getOpenCodeAuthHeaders())),
      accept: 'application/json', 'accept-encoding': 'identity' };
    const upstream = await fetch(buildOpenCodeUrl(path, ''), { method: 'GET', headers,
      signal: signal ?? createUpstreamReadSignal({ timeoutMs: sessionMs }) });
    const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
    const bodyText = await upstream.text();
    const isJson = contentType.toLowerCase().includes('application/json');
    const result = { upstream, contentType, bodyText, isJson };
    if (!isJson) return { ...result, payload: null, parseError: null };
    try {
      const payload: unknown = JSON.parse(bodyText);
      return { ...result, payload, parseError: null };
    } catch (parseError) { return { ...result, payload: null, parseError }; }
  }
  const getRequestUpstreamPath = (req: Request) => canonicalQuery(withoutOwnOriginQuery(req.originalUrl || req.url));

  mcpOAuthSignIn?.registerCallbackRoute(app);
  if (openCodeTrust) {
    app.all(OPENCODE_TRUST_ROUTE, async (req, res) => {
      try {
        const { status, body } = await openCodeTrust.handleRoute({ method: req.method || '', query: req.query, body: req.body });
        res.setHeader('Cache-Control', 'no-store');
        res.status(status).json(body);
      } catch (error) {
        console.error('[proxy] OpenCode trust check failed:', reason(error));
        res.status(500).json({ error: 'Failed to check the folder configuration' });
      }
    });
  }
  app.use(applySettingsSdkScope);
  app.use('/api', createReadinessHold({ getRuntime, readyGraceMs: deps.OPEN_CODE_READY_GRACE_MS }));
  app.use('/api', async (req, _res, next) => {
    const folders = namedDirectories(req, local(req.url));
    if (!folders.length) return next();
    const timer = Promise.withResolvers<void>();
    const timeout = setTimeout(timer.resolve, holdMs);
    try {
      await Promise.race([Promise.all(folders.map(folder => removal(folder))), timer.promise]);
    } catch (error) {
      return next(error);
    } finally { clearTimeout(timeout); }
    next();
  });

  const resolveSessionDirectory = createSessionDirectoryResolver({ fetchImpl: fetch, buildOpenCodeUrl, getOpenCodeAuthHeaders });
  async function checkoutFolders(req: Request, res: Response) {
    const folders = namedDirectories(req, local(req.url)).filter(Boolean);
    const { pathname } = local(req.originalUrl || req.url);
    const canonicalize = getSessionDirectoryCanonicalizer?.() ?? null;
    if (canonicalize && req.method === 'POST' && pathname === '/api/session') {
      const created = await readCanonicalCreateBody(() => read(req, res), canonicalize, chatsRoot);
      if (created.refusal) return { refusal: created.refusal };
      req.body = created.body;
    }
    const moved = sessionMoveOf(req.method || '', pathname);
    if (!moved) return { folders };
    let source;
    try { source = await resolveSessionDirectory(moved, { fresh: true }); } catch {
      return { refusal: { status: 503, body: { error: 'Could not read the folder of the session being moved' } } };
    }
    const { refusal, destination } = await readMoveDestination(() => read(req, res), source);
    if (refusal) return { refusal };
    if (destination) folders.push(destination);
    if (destination && canonicalize && req.body !== undefined) req.body = await canonicalizeMoveBodyDirectory(req.body, canonicalize);
    if (source) folders.push(source);
    return { folders };
  }
  app.use('/api', async (req, res, next) => {
    normalizeForwardedDirectoryHeaders(req.headers);
    const deadline = Date.now() + readyMs;
    try {
      const { folders, refusal } = await checkoutFolders(req, res);
      if (refusal) return res.status(refusal.status).json(refusal.body);
      if (!folders?.length) return next();
      while (!gone(req, res)) {
        const state = inspect(await Promise.all(folders.map(folder => readWorktreeBootstrapStatus(folder))));
        if (gone(req, res)) return;
        if (state === true) return next();
        if (state) {
          if (isGlobalRead(req.method || '', local(req.originalUrl || req.url).pathname)) return next();
          return res.status(503).json({ error: state.error || 'Worktree bootstrap failed' });
        }
        if (Date.now() >= deadline) return res.status(503).json({ error: 'Timed out waiting for worktree checkout' });
        await new Promise(resolve => setTimeout(resolve, 75));
      }
    } catch (error) { next(error); }
  });
  if (openCodeTrust) {
    app.use('/api', async (req, res, next) => {
      try {
        const refusal = await openCodeTrust.refusalFor({ method: req.method || '', path: req.originalUrl || req.url, headers: req.headers,
          resolveSessionDirectory, readBody: () => read(req, res) });
        if (!refusal) return next();
        if (!res.headersSent) res.status(refusal.status).json(refusal.body);
      } catch (error) { next(error); }
    });
  }

  app.get('/api/session', async (req, res, next) => {
    try {
      const signal = createUpstreamReadSignal({ res, timeoutMs: sessionMs });
      const page = planSessionPage(req, await getRequestUpstreamPath(req), Boolean(merge), machineAwareHostLimit);
      const { upstream, contentType, payload, bodyText } = await fetchSessionListPayload(page.path, { req, signal });
      res.status(upstream.status);
      applyForwardProxyResponseHeaders(upstream.headers, res);
      res.setHeader('content-type', contentType);
      if (!sessionListRecords(payload)) return res.end(bodyText);
      const ended = withoutCursorPastTheEnd(payload, page.path);
      const visible = hiddenSessions ? hiddenSessions.filterSessionList(ended) : ended;
      const list = rootsOnlyWhenAsked(req.get('x-openchamber-roots-only'), await overlayList(sanitizeSessionListPayload(visible)));
      res.json(page.merge && merge ? await merge(list, page.limit, page.machineId) : list);
    } catch (error) { sessionReadFailed(req, res, next, 'forwardSanitizedSessionListRequest', error); }
  });
  app.get('/api/session/active', async (req, res, next) => {
    if (!hiddenSessions) return next();
    try {
      const result = await fetchSessionListPayload(await getRequestUpstreamPath(req), { req });
      res.status(result.upstream.status);
      res.setHeader('content-type', result.contentType);
      if (!result.isJson || result.parseError || !result.upstream.ok) return res.end(result.bodyText);
      res.json(hiddenSessions.filterActive(result.payload));
    } catch (error) {
      const status = statusOf(error);
      if (status !== null && !res.headersSent) res.status(status).json({ error: failureText(503) });
    }
  });
  app.get('/api/session/:sessionID', async (req, res, next) => {
    if (!getArchivedSessions && !getStoredSessionState && !getUnreadBaseline) return next();
    try {
      const signal = createUpstreamReadSignal({ res, timeoutMs: sessionMs });
      const { upstream, contentType, payload, bodyText } = await fetchSessionListPayload(await getRequestUpstreamPath(req), { req, signal });
      res.status(upstream.status);
      applyForwardProxyResponseHeaders(upstream.headers, res);
      res.setHeader('content-type', contentType);
      const found = findSession(payload);
      const apply = found && await ownedState();
      if (!found || !apply) return res.end(bodyText);
      const data = apply(found.session);
      res.json(found.wrapped && payload instanceof Object ? { ...payload, data } : data);
    } catch (error) { sessionReadFailed(req, res, next, 'forwardSessionGetRequest', error); }
  });
  registerMessageRoutes(app, { chatReplies, timeoutMs: sessionMs, getRequestUpstreamPath, fetchSessionListPayload, sessionReadFailed });
  const forwardSse = createSseForwarder({ buildOpenCodeUrl, getOpenCodeAuthHeaders, spaceEventHub, heartbeatMs, stallMs });
  app.get('/api/global/event', (req, res) => {
    req.url = req.url.replace('/api/global/event', '/api/event');
    req.originalUrl = req.originalUrl.replace('/api/global/event', '/api/event');
    return forwardSse(req, res);
  });
  app.get('/api/event', forwardSse);

  const late = new WeakSet<Request>();
  const encodings = new WeakMap<Request, string | string[]>();
  const agent = agentPool(target);
  const proxy = createProxyMiddleware<Request, Response>({
    target: target(), router: target, changeOrigin: true, timeout: requestMs, proxyTimeout: requestMs,
    get agent() { return agent(); },
    pathRewrite: path => `/api${path === '/' ? '' : path}`,
    on: {
      proxyReq(out, req, res) {
        const close = () => { if (!res.writableEnded) out.destroy(); };
        res.once('close', close);
        out.once('close', () => res.off('close', close));
        if (res.destroyed) close();
        const encoding = encodings.get(req);
        if (encoding !== undefined) req.headers['accept-encoding'] = String(encoding);
        replay(out, req);
      },
      proxyRes({ headers }) {
        for (const key of Object.keys(headers || {})) if (!shouldForwardProxyResponseHeader(key)) delete headers[key];
      },
      error(error, req, res) {
        if (req?.aborted || res?.writableEnded || res?.destroyed || req?.socket?.destroyed || ('socket' in res && res.socket?.destroyed)) return;
        logFailure(req, 'onApiProxyError', error, late.has(req));
        if (!late.has(req)) sendFailure(markRefusedPrompt({ method: req.method ?? '', originalUrl: req.originalUrl }, res, failureClass(error)), isTimeout(error) ? 504 : 503);
      },
    },
  });
  app.use('/api', async (req, _res, next) => {
    try {
      const url = await canonicalQuery(req.url);
      if (url !== req.url) req.url = url;
    } catch { return next(); }
    next();
  });
  app.use('/api', (req, res, next) => {
    if (requestMs > 0) {
      const timeout = setTimeout(() => {
        late.add(req);
        if (sendFailure(res, 504)) res.once('finish', () => req.destroy?.());
      }, requestMs);
      timeout.unref();
      const clear = () => clearTimeout(timeout);
      res.once('finish', clear);
      res.once('close', clear);
    }
    next();
  });
  mcpOAuthSignIn?.registerStartRoutes(app, { readBody: read });
  registerAccountActivation?.(app);
  app.use('/api', (req, _res, next) => {
    for (const name of PROXY_REQUEST_HEADERS_TO_STRIP) delete req.headers[name];
    const { Authorization } = getOpenCodeAuthHeaders();
    if (Authorization) req.headers.authorization = Authorization;
    if (req.headers['accept-encoding'] !== undefined) encodings.set(req, req.headers['accept-encoding']);
    req.headers['accept-encoding'] = 'identity';
    next();
  });
  app.use('/api', proxy);
};
