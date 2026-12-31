import { describeNodeFailure } from '../../node-failure.js';
import { upstreamKeyOfNode } from '../../node-session-keys.js';
import { areRemoteMachinesBlocked } from '../enterprise-mode.js';
import { isJsonObject } from '../event-stream/guards.js';
import { NODE_QUOTA_CAPABILITY, NODE_QUOTA_LIMIT_RESETS_CAPABILITY, NODE_UPDATE_CAPABILITY } from '../node-self/status.js';
import { isSettingsSdkRoute } from '../opencode/settings-sdk-scope.js';
import { answerFailure, createUpstreamForwarder, readRequestBody, refuseRepeatedDirectoryHeader, requestedDirectories, stripCredentialQuery } from '../upstreams/forwarder.js';
import { createAnswerRewriter, createLineRewriter } from './answer-rewriter.js';
import { NodeError } from './errors.js';
import { adaptWaitSnapshot } from './extension-waits.js';
import { bodyRouteOf, machinePathFor, translateBody, translateQuery } from './path-fields.js';
import { adaptSessionRecord, isUnderNodesRoot, keyOnNode, parseNodeKey, SESSION_ID_ROUTE } from './paths.js';
import { classifyNodeRoute, INTERNAL_NODE_REFUSAL, isQuotaLimitReset, isQuotaRoute, machineReadPath, machineUpdatePath, squadArtifactRefusal } from './policy.js';
import { admittedSessionOf, promptMessageIdOf, VIA_MESSAGE_HEADER } from './push-rule.js';
import type { JsonValue } from '../../../contracts/lib/event-stream/contracts.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { UpstreamFailure, UpstreamPolicy } from '../upstreams/contracts.js';
import type { AnswerPath } from '../../../contracts/lib/nodes/answer-rewriter.js';
import type * as API from '../../../contracts/lib/nodes/dispatcher.js';
export type * from '../../../contracts/lib/nodes/dispatcher.js';
export { describeNodeFailure };

export const MAX_TRANSLATED_BODY_BYTES = 50 * 1024 * 1024;
type Sessions = API.NodeDispatcherSessions;
type DirectoryRequest = Parameters<typeof API.nodeRouteOf>[0];
type Named = Extract<API.NodeRoute, { kind: 'node' }>;
type Adapt = (payload: JsonValue) => JsonValue;
type Sent = { failure: UpstreamFailure } | { body: Buffer | null };
const refusal = (status: number, code: string, message: string): UpstreamFailure => ({ status, code, message });
const outside = refusal(400, 'directory_outside_node', 'A request to a machine may name directories of that machine only.');
const unknown = refusal(404, 'node_not_found', 'There is no such machine.');
const unreachable = refusal(503, 'node_unreachable', 'The machine cannot be reached right now.');
const outdated = (action: string) => refusal(409, 'needs_update', `Update OpenChamber on this machine ${action}`);
const answer = (res: Response, { status, code, message }: UpstreamFailure) => answerFailure(res, status, code, message);
const directoryHeader = 'x-opencode-directory';
const encodingHeader = 'x-opencode-directory-encoding';
const waits = /^\/api\/extension-waits\/?$/i;
const waitStop = /^\/api\/extension-waits\/sessions\/([^/]+)\/?$/i;
const metadataWrite = /^\/api\/openchamber\/sessions\/([^/]+)\/(?:metadata(?:\/compare-and-set)?|links)$/;
const adapted = [['GET|POST', '/api/session'], ['GET|PATCH', '/api/session/[^/]+'], ['POST', '/api/session/[^/]+/fork'], ['GET', '/api/session/[^/]+/children']]
  .map(([methods, path]) => new RegExp(`^(?:${methods}) ${path}$`));
const rewritten: { route: RegExp; paths: AnswerPath[]; lines?: true }[] = [
  { route: /^\/api\/message-queue(?:\/|$)/, paths: [['session', 'directory'], ['sessions', '*', 'directory']] },
  { route: /^\/api\/git\/status\/batch$/, paths: [['directory']], lines: true },
  { route: /^\/api\/fs\/git-dirs$/, paths: [['path'], ['repositories', '*', 'path']] },
  { route: /^\/api\/git\/(?:projects|project-worktrees)$/, paths: [['directory'], ['root'], ['worktrees', '*', 'path']].map(path => ['projects', '*', ...path]) },
  { route: /^\/api\/git\/worktrees\/archives$/, paths: [['path'], ['archives', '*', 'path']] },
  { route: /^\/api\/dev-servers$/, paths: [['servers', '*', 'directory']] },
  { route: /^\/api\/git\/integrate\/[a-z-]+$/, paths: [['repoRoot'], ['state', 'repoRoot'], ['state', 'tempWorktreePath'], ['sessionsDirectory'],
    ['*', 'state', 'repoRoot'], ['*', 'state', 'tempWorktreePath']] },
];

export const nodeRouteOf: typeof API.nodeRouteOf = (req, url, sessions) => {
  if (!url.pathname.toLowerCase().startsWith('/api/')) return null;
  const directories = requestedDirectories(req, url);
  const named = directories.filter(isUnderNodesRoot);
  if (named.length) {
    const [nodeId, ...others] = new Set(named.map(directory => parseNodeKey(directory)?.nodeId ?? ''));
    if (!nodeId || others.length || named.length < directories.length) return { kind: 'refused', failure: outside };
    return { kind: 'node', nodeId };
  }
  const sessionId = directories.length ? undefined : SESSION_ID_ROUTE.exec(url.pathname)?.[1];
  if (!sessionId) return null;
  if (sessions.isConflicting(sessionId)) {
    return { kind: 'refused', failure: refusal(409, 'session_id_conflict', 'Two places hold a session with this id; open it from its folder.') };
  }
  const nodeId = sessions.holderOf(sessionId);
  return nodeId === null ? null : { kind: 'node', nodeId, sessionId };
};
function unlistedSession(req: DirectoryRequest, url: URL, sessions: Sessions) {
  if (!url.pathname.toLowerCase().startsWith('/api/') || requestedDirectories(req, url).length) return null;
  const id = SESSION_ID_ROUTE.exec(url.pathname)?.[1] ?? '';
  return /^ses_[A-Za-z0-9]{8,64}$/.test(id) && sessions.holderOf(id) === null ? id : null;
}
export const adaptSessionAnswer: typeof API.adaptSessionAnswer = (node, project = record => record) => payload => {
  const adapt = (record: JsonValue) => project(adaptSessionRecord(node, record));
  if (Array.isArray(payload)) return payload.map(adapt);
  if (!isJsonObject(payload)) return adapt(payload);
  const { data } = payload;
  if (Array.isArray(data)) return { ...payload, data: data.map(adapt) };
  return data !== undefined && isJsonObject(data) ? { ...payload, data: adapt(data) } : adapt(payload);
};
function translateHeader(req: Request, node: string) {
  const [value] = requestedDirectories({ headers: { ...req.headers }, rawHeaders: [] }, new URL('http://localhost/'));
  if (value === undefined || value === `/nodes/${node}@settings`) {
    delete req.headers[directoryHeader];
    delete req.headers[encodingHeader];
    return true;
  }
  const path = machinePathFor(node, value);
  if (path.ok) Object.assign(req.headers, { [directoryHeader]: encodeURIComponent(path.value), [encodingHeader]: 'uri' });
  return path.ok;
}
async function readBody(req: Request, node: string, method: string, pathname: string, limit: number): Promise<Sent> {
  const route = bodyRouteOf(method, pathname);
  const control = method === 'POST' && /^\/api\/openchamber\/control\/?$/i.test(pathname);
  if (control && (req.headers['content-encoding'] || 'identity') !== 'identity') {
    return { failure: refusal(415, 'unsupported_encoding', 'Send machine control requests as uncompressed JSON.') };
  }
  if (!route && !control || req.readableEnded) return { body: null };
  const raw = await readRequestBody(req, limit);
  if (raw === null) return { failure: refusal(413, 'body_too_large', 'This request body is larger than the hub reads for a machine.') };
  if (!raw.length) return { body: raw };
  let body: JsonValue;
  try { body = JSON.parse(raw.toString('utf8')); }
  catch { return { failure: refusal(400, 'invalid_body', 'This request body is not JSON.') }; }
  if (control && isJsonObject(body)) {
    const { action, input } = body;
    const refused = squadArtifactRefusal(action, input);
    if (refused) return { failure: refused };
    if (input !== undefined && isJsonObject(input) && ['remoteOwner', 'requireSlot'].some(key => Object.hasOwn(input, key))) return { failure: INTERNAL_NODE_REFUSAL };
  }
  const message = admittedSessionOf(method, pathname) === null ? null : promptMessageIdOf(body);
  if (message) req.headers[VIA_MESSAGE_HEADER] = message;
  const translated = route ? translateBody(node, route, body) : { ok: true as const, body };
  return translated.ok ? { body: Buffer.from(JSON.stringify(translated.body)) } : { failure: outside };
}
async function targetPath(node: string, method: string, url: URL, nodes: API.NodeDispatcherNodes, sessions: Sessions) {
  const { pathname, searchParams } = url;
  const lacks = async (capability: string) => !(await nodes.capabilitiesOf(node)).includes(capability);
  const update = machineUpdatePath(method, pathname);
  if (update && await lacks(NODE_UPDATE_CAPABILITY)) return outdated('itself once; after that it can be updated from here.');
  if (isQuotaRoute(pathname) && await lacks(NODE_QUOTA_CAPABILITY)) return outdated('to see its usage here.');
  if (isQuotaLimitReset(method, pathname) && await lacks(NODE_QUOTA_LIMIT_RESETS_CAPABILITY)) return outdated('to see and use its limit resets here.');
  if (update) {
    for (const name of ['directory', 'location[directory]', 'installId', 'currentVersion']) searchParams.delete(name);
    if (method === 'GET') searchParams.set('reportUsage', 'false');
    return { path: update };
  }
  const path = method === 'GET' && pathname === '/api/openchamber/node/version' ? '/api/version' : machineReadPath(method, pathname);
  if (path === null) return refusal(400, 'invalid_path', 'Invalid machine request path.');
  const stopped = method === 'DELETE' ? waitStop.exec(pathname)?.[1] : undefined;
  if (stopped && sessions.index.sessionDropCode(upstreamKeyOfNode(node), decodeURIComponent(stopped)) !== null) {
    return refusal(409, 'session_id_conflict', 'This session belongs to another server.');
  }
  return { path, bounded: Boolean(stopped) || method === 'GET' && (waits.test(pathname) || /^\/api\/openchamber\/render\/later\/?$/i.test(pathname)) };
}

export const createNodeDispatcher: typeof API.createNodeDispatcher = ({
  nodes, sessions, project = (_, record) => record, maxBodyBytes = MAX_TRANSLATED_BODY_BYTES, logger = console,
}) => {
  const revoked = "The machine no longer accepts the hub's token; add it again";
  const refused = () => new NodeError('node_refused', revoked);
  const policy: UpstreamPolicy = {
    logTag: '[nodes]', name: node => `machine ${node}`, isKnown: node => nodes.isKnown(node), notFound: unknown, describeFailure: describeNodeFailure,
    isStaleStream: () => false, sessionExpired: refusal(502, 'node_refused', `${revoked}.`),
    eventStreamGuard: path => /\/tool-events\/?(?:\?|$)/i.test(path) ? () => !areRemoteMachinesBlocked() : undefined,
    errors: {
      notFound: node => new NodeError('node_not_found', `There is no machine ${node}`), renewedRefused: refused,
      bodyConsumed: () => new NodeError('node_request_body_consumed', 'The body of this request was read on the hub before the dispatcher saw it'),
      redirected: () => new NodeError('node_redirected', 'The machine answered with a redirect, which is not followed'),
      timedOut: () => new NodeError('node_unreachable', 'The machine did not answer in time'),
      tooLarge: () => new NodeError('node_answer_too_large', 'The machine sent a larger answer than the hub adapts'),
    },
  };
  const forwarder = createUpstreamForwarder({
    requester: nodes.requester, policy, logger,
    auth: {
      close: () => undefined, renew: async () => { throw refused(); },
      async headersFor(node) {
        const token = await nodes.tokenOf(node);
        if (token) return { authorization: `Bearer ${token}` };
        throw new NodeError('node_refused', 'The hub holds no token for this machine');
      },
      async accepts(node, headers) {
        const { status, body } = await nodes.requester.request(node, { method: 'GET', path: '/api/openchamber/node/status', headers, body: null });
        body.resume();
        if (status === 200) return true;
        if (status === 401 || status === 403) return false;
        throw new NodeError('node_unreachable', `The machine answered its status with ${status}`);
      },
    },
  });
  function adapterFor(node: string, method: string, pathname: string): Adapt | null {
    const projected = (record: JsonValue) => project(node, record);
    const id = method === 'POST' ? metadataWrite.exec(pathname)?.[1] : undefined;
    if (id) return payload => {
      if (!isJsonObject(payload) || payload.metadata === undefined) return payload;
      const view = projected({ id, metadata: payload.metadata });
      const metadata = isJsonObject(view) ? view.metadata : undefined;
      return metadata === undefined || metadata === payload.metadata ? payload : { ...payload, viewMetadata: metadata };
    };
    if (adapted.some(route => route.test(`${method} ${pathname}`))) return adaptSessionAnswer(node, projected);
    if (method !== 'GET') return null;
    if (/^\/api\/sessions\/status\/?$/i.test(pathname)) return payload => isJsonObject(payload) ? { ...payload, machine: node } : payload;
    return waits.test(pathname) ? adaptWaitSnapshot(node, sessions.index) : null;
  }
  function rewriterFor(node: string, pathname: string) {
    const entry = rewritten.find(item => item.route.test(pathname));
    if (!entry) return null;
    const rewrite = (value: string) => keyOnNode(node, value);
    if (!entry.lines) return () => createAnswerRewriter(entry.paths, rewrite);
    return () => createLineRewriter(entry.paths, rewrite, () => logger.warn?.(
      `[nodes] a line of machine ${node}'s answer to ${pathname} is not JSON or is longer than the hub rewrites; it passed unchanged`));
  }
  async function reachable(node: string, method: string, pathname: string) {
    nodes.want(node);
    const reach = nodes.reachOf(node);
    if (reach === 'refused' || reach === 'needs_update') return false;
    return method !== 'POST' || !/^\/api\/session\/?$/i.test(pathname) || await nodes.checkReach?.(node) !== false;
  }
  async function forward(req: Request, res: Response, next: () => void, url: URL, route: Named) {
    const method = (req.method ?? 'GET').toUpperCase();
    const { pathname, searchParams } = url;
    const denied = classifyNodeRoute(method, pathname);
    if (denied) return answer(res, denied);
    const node = route.sessionId === undefined ? route.nodeId : await sessions.confirmHolder(route.sessionId);
    if (node === null) return next();
    if (!await nodes.isKnown(node)) return answer(res, unknown);
    if (!await reachable(node, method, pathname)) return answer(res, unreachable);
    const settings = `/nodes/${node}@settings`;
    const configures = isSettingsSdkRoute(pathname) || /^\/api\/(?:config\/|provider(?:\/|$))/.test(pathname);
    if (configures && requestedDirectories(req, url).includes(settings)) searchParams.set('machineOnly', '1');
    for (const name of ['directory', 'location[directory]']) searchParams.delete(name, settings);
    if (!translateQuery(node, searchParams) || !translateHeader(req, node)) return answer(res, outside);
    stripCredentialQuery(url);
    delete req.headers[VIA_MESSAGE_HEADER];
    const sent = await readBody(req, node, method, pathname, maxBodyBytes);
    if ('failure' in sent) return answer(res, sent.failure);
    const target = await targetPath(node, method, url, nodes, sessions);
    if ('status' in target) return answer(res, target);
    await forwarder.forward(req, res, node, target.path, url.search, {
      body: sent.body, adaptJson: adapterFor(node, method, pathname), rewriteAnswer: rewriterFor(node, pathname), timeoutMs: target.bounded ? 15000 : undefined,
    });
  }
  const routeOf: ReturnType<typeof API.createNodeDispatcher>['routeOf'] = req =>
    nodeRouteOf(req, new URL(String(req.originalUrl ?? req.url), 'http://localhost'), sessions);
  return {
    routeOf, close: forwarder.close, skipsBodyParsing: req => routeOf(req) !== null,
    async middleware(req, res, next) {
      const url = new URL(req.originalUrl ?? req.url, 'http://localhost');
      if (refuseRepeatedDirectoryHeader(req, res, url.pathname)) return;
      let route = nodeRouteOf(req, url, sessions);
      if (!route) {
        const sessionId = unlistedSession(req, url, sessions);
        const nodeId = sessionId && await sessions.findHolder?.(sessionId).catch(() => null);
        if (!sessionId || !nodeId) return next();
        route = { kind: 'node', nodeId, sessionId };
      }
      if (route.kind === 'refused') return answer(res, route.failure);
      try { await forward(req, res, next, url, route); } catch (error) { answer(res, describeNodeFailure(error)); }
    },
  };
};
