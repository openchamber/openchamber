import type { IncomingMessage } from 'node:http';

import type { JsonValue } from '../event-stream/contracts.js';
import { isJsonObject } from '../event-stream/guards.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import type { UpstreamFailure, UpstreamPolicy, UpstreamRequester } from '../upstreams/contracts.js';
import { answerFailure, createUpstreamForwarder, refuseRepeatedDirectoryHeader, requestedDirectories, stripCredentialQuery } from '../upstreams/forwarder.js';
import { NodeError, failureCode, shortText } from './errors.js';
import { adaptWaitSnapshot } from './extension-waits.js';
import { upstreamKeyOfNode, type NodeSessions } from './sessions.js';
import { bodyRouteOf, machinePathFor, translateBody, translateQuery } from './path-fields.js';
import { createAnswerRewriter, createLineRewriter } from './answer-rewriter.js';
import type { AnswerPath } from './answer-rewriter.js';
import { adaptSessionRecord, isUnderNodesRoot, keyOnNode, parseNodeKey, SESSION_ID_ROUTE } from './paths.js';
import { classifyNodeRoute, INTERNAL_NODE_REFUSAL, isQuotaLimitReset, isQuotaRoute, machineReadPath, machineUpdatePath, squadArtifactRefusal } from './policy.js';
import { admittedSessionOf, promptMessageIdOf, VIA_MESSAGE_HEADER } from './push-rule.js';
import { NODE_ID } from './registry.js';
import { NODE_QUOTA_CAPABILITY, NODE_QUOTA_LIMIT_RESETS_CAPABILITY, NODE_UPDATE_CAPABILITY } from '../node-self/status.js';
import { isSettingsSdkRoute } from '../opencode/settings-sdk-scope.js';
import { areRemoteMachinesBlocked } from '../enterprise-mode.js';

export const MAX_TRANSLATED_BODY_BYTES = 50 * 1024 * 1024;

const ADAPTED_ROUTES: readonly { method: string; pattern: RegExp }[] = Object.freeze([
  { method: 'GET', pattern: /^\/api\/session$/ },
  { method: 'POST', pattern: /^\/api\/session$/ },
  { method: 'GET', pattern: /^\/api\/session\/[^/]+$/ },
  { method: 'PATCH', pattern: /^\/api\/session\/[^/]+$/ },
  { method: 'POST', pattern: /^\/api\/session\/[^/]+\/fork$/ },
  { method: 'GET', pattern: /^\/api\/session\/[^/]+\/children$/ },
]);

type DirectoryRequest = Pick<IncomingMessage, 'headers' | 'method'> & Partial<Pick<IncomingMessage, 'rawHeaders'>>;

export type NodeReachState = 'checking' | 'online' | 'unreachable' | 'needs_update' | 'refused';

export interface NodeDispatcherNodes {
  isKnown(nodeId: string): Promise<boolean>;
  reachOf(nodeId: string): NodeReachState | null;
  capabilitiesOf(nodeId: string): Promise<readonly string[]>;
  tokenOf(nodeId: string): Promise<string | null>;
  requester: UpstreamRequester;
  want(nodeId: string): void;
}

export interface NodeDispatcherSessions {
  index: NodeSessions['index'];
  holderOf(sessionId: string): string | null;
  confirmHolder(sessionId: string): Promise<string | null>;
  findHolder?(sessionId: string): Promise<string | null>;
  isConflicting(sessionId: string): boolean;
}

export type NodeRoute = { kind: 'node'; nodeId: string; sessionId?: string } | { kind: 'refused'; failure: UpstreamFailure } | null;

const STATUS_OF_CODE = new Map(Object.entries({
  enterprise_mode: 403,
  node_not_found: 404,
  node_unreachable: 503,
  node_refused: 502,
  node_redirected: 502,
  node_request_body_consumed: 500,
  node_answer_too_large: 502,
  https_required: 502,
}));

export const describeNodeFailure = <Failure,>(error: Failure): UpstreamFailure => {
  const code = failureCode(error);
  if (error instanceof NodeError && code !== null) {
    return { status: STATUS_OF_CODE.get(code) ?? 502, code, message: shortText(error.message) };
  }
  return { status: 502, code: 'node_unreachable', message: 'The machine could not be reached.' };
};

const outsideNode: UpstreamFailure = { status: 400, code: 'directory_outside_node', message: 'A request to a machine may name directories of that machine only.' };

const SESSION_ID = /^ses_[A-Za-z0-9]{8,64}$/;

const unknownSessionIdOf = (req: DirectoryRequest, url: URL, sessions: NodeDispatcherSessions) => {
  if (!url.pathname.toLowerCase().startsWith('/api/') || requestedDirectories(req, url).length > 0) return null;
  const sessionId = SESSION_ID_ROUTE.exec(url.pathname)?.[1];
  return sessionId && SESSION_ID.test(sessionId) && sessions.holderOf(sessionId) === null ? sessionId : null;
};

export const nodeRouteOf = (req: DirectoryRequest, url: URL, sessions: NodeDispatcherSessions): NodeRoute => {
  if (!url.pathname.toLowerCase().startsWith('/api/')) return null;
  const directories = requestedDirectories(req, url);
  const named = directories.filter(isUnderNodesRoot);
  if (named.length > 0) {
    const nodeIds = new Set(named.map((directory) => parseNodeKey(directory)?.nodeId ?? ''));
    const [nodeId] = [...nodeIds];
    if (nodeIds.size !== 1 || !nodeId || named.length !== directories.length) return { kind: 'refused', failure: outsideNode };
    return { kind: 'node', nodeId };
  }
  if (directories.length > 0) return null;
  const sessionId = SESSION_ID_ROUTE.exec(url.pathname)?.[1];
  if (!sessionId) return null;
  if (sessions.isConflicting(sessionId)) {
    return { kind: 'refused', failure: { status: 409, code: 'session_id_conflict', message: 'Two places hold a session with this id; open it from its folder.' } };
  }
  const holder = sessions.holderOf(sessionId);
  return holder === null ? null : { kind: 'node', nodeId: holder, sessionId };
};

const REWRITTEN_ANSWERS: readonly { pattern: RegExp; paths: readonly AnswerPath[]; lines?: true }[] = Object.freeze([
  { pattern: /^\/api\/message-queue(?:\/|$)/, paths: [['session', 'directory'], ['sessions', '*', 'directory']] },
  { pattern: /^\/api\/git\/status\/batch$/, paths: [['directory']], lines: true },
  { pattern: /^\/api\/fs\/git-dirs$/, paths: [['path'], ['repositories', '*', 'path']] },
  { pattern: /^\/api\/git\/(?:projects|project-worktrees)$/, paths: [['projects', '*', 'directory'], ['projects', '*', 'root'], ['projects', '*', 'worktrees', '*', 'path']] },
  { pattern: /^\/api\/git\/worktrees\/archives$/, paths: [['path'], ['archives', '*', 'path']] },
  { pattern: /^\/api\/dev-servers$/, paths: [['servers', '*', 'directory']] },
  {
    pattern: /^\/api\/git\/integrate\/[a-z-]+$/,
    paths: [['repoRoot'], ['state', 'repoRoot'], ['state', 'tempWorktreePath'], ['sessionsDirectory'], ['*', 'state', 'repoRoot'], ['*', 'state', 'tempWorktreePath']],
  },
]);

const adaptsAnswer = (method: string, pathname: string) => ADAPTED_ROUTES.some((route) => route.method === method && route.pattern.test(pathname));
const METADATA_WRITE = /^\/api\/openchamber\/sessions\/([^/]+)\/(?:metadata(?:\/compare-and-set)?|links)$/;

export const adaptSessionAnswer = (nodeId: string, project: (record: JsonValue) => JsonValue = (record) => record) => (payload: JsonValue): JsonValue => {
  const adapt = (record: JsonValue) => project(adaptSessionRecord(nodeId, record));
  if (Array.isArray(payload)) return payload.map(adapt);
  if (isJsonObject(payload) && Array.isArray(payload.data)) {
    return { ...payload, data: payload.data.map(adapt) };
  }
  if (isJsonObject(payload) && isJsonObject(payload.data)) return { ...payload, data: adapt(payload.data) };
  return adapt(payload);
};

const LATER_PAGES_SNAPSHOT = /^\/api\/openchamber\/render\/later\/?$/i;
const WAITS_SNAPSHOT = /^\/api\/extension-waits\/?$/i;
const WAIT_STOP = /^\/api\/extension-waits\/sessions\/([^/]+)\/?$/i;
const CONTROL_REQUEST_TIMEOUT_MS = 15_000;
const STATUS_SNAPSHOT = /^\/api\/sessions\/status\/?$/i;
const nameMachine = (nodeId: string) => (payload: JsonValue): JsonValue => (isJsonObject(payload) ? { ...payload, machine: nodeId } : payload);

const answerRewriter = (nodeId: string, pathname: string, logger: { warn?: (message: string) => void }) => {
  const rewritten = REWRITTEN_ANSWERS.find((entry) => entry.pattern.test(pathname));
  if (!rewritten) return null;
  const rewrite = (value: string) => keyOnNode(nodeId, value);
  if (!rewritten.lines) return () => createAnswerRewriter(rewritten.paths, rewrite);
  return () => createLineRewriter(rewritten.paths, rewrite, () => logger.warn?.(`[nodes] a line of machine ${nodeId}'s answer to ${pathname} is not JSON or is longer than the hub rewrites; it passed unchanged`));
};

const readBody = (req: IncomingMessage, cap: number) => new Promise<Buffer | null>((resolve, reject) => {
  const chunks: Buffer[] = [];
  let size = 0;
  let over = false;
  req.on('data', (chunk: Buffer) => {
    if (over) return;
    size += chunk.length;
    if (size > cap) {
      over = true;
      resolve(null);
      req.resume();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)); });
  req.on('error', reject);
});

const translateDirectoryHeader = (req: DirectoryRequest, nodeId: string) => {
  const header = req.headers['x-opencode-directory'];
  if (header === undefined) return true;
  const values = requestedDirectories({ headers: { ...req.headers }, rawHeaders: [] }, new URL('http://localhost/'));
  const [value] = values;
  if (value === undefined || value === `/nodes/${nodeId}@settings`) {
    delete req.headers['x-opencode-directory'];
    delete req.headers['x-opencode-directory-encoding'];
    return true;
  }
  const result = machinePathFor(nodeId, value);
  if (!result.ok) return false;
  req.headers['x-opencode-directory'] = encodeURIComponent(result.value);
  req.headers['x-opencode-directory-encoding'] = 'uri';
  return true;
};

export function createNodeDispatcher({ nodes, sessions, project = (_, record) => record, maxBodyBytes = MAX_TRANSLATED_BODY_BYTES, logger = console }: {
  nodes: NodeDispatcherNodes;
  sessions: NodeDispatcherSessions;
  project?: (nodeId: string, record: JsonValue) => JsonValue;
  maxBodyBytes?: number;
  logger?: { warn?: (message: string) => void };
}) {
  const policy: UpstreamPolicy = {
    logTag: '[nodes]',
    name: (nodeId) => `machine ${nodeId}`,
    isKnown: (nodeId) => nodes.isKnown(nodeId),
    eventStreamGuard: (path) => /\/tool-events\/?(?:\?|$)/i.test(path) ? () => !areRemoteMachinesBlocked() : undefined,
    notFound: { status: 404, code: 'node_not_found', message: 'There is no such machine.' },
    describeFailure: describeNodeFailure,
    isStaleStream: () => false,
    errors: {
      notFound: (nodeId) => new NodeError('node_not_found', `There is no machine ${nodeId}`),
      bodyConsumed: () => new NodeError('node_request_body_consumed', 'The body of this request was read on the hub before the dispatcher saw it'),
      redirected: () => new NodeError('node_redirected', 'The machine answered with a redirect, which is not followed'),
      renewedRefused: () => new NodeError('node_refused', 'The machine no longer accepts the hub\'s token; add it again'),
      timedOut: () => new NodeError('node_unreachable', 'The machine did not answer in time'),
      tooLarge: () => new NodeError('node_answer_too_large', 'The machine sent a larger answer than the hub adapts'),
    },
    sessionExpired: { status: 502, code: 'node_refused', message: 'The machine no longer accepts the hub\'s token; add it again.' },
  };

  const forwarder = createUpstreamForwarder({
    requester: nodes.requester,
    auth: {
      headersFor: async (nodeId) => {
        const token = await nodes.tokenOf(nodeId);
        if (!token) throw new NodeError('node_refused', 'The hub holds no token for this machine');
        return { authorization: `Bearer ${token}` };
      },
      accepts: async (nodeId, credential) => {
        const answer = await nodes.requester.request(nodeId, {
          method: 'GET', path: '/api/openchamber/node/status', headers: credential, body: null,
        });
        answer.body.resume();
        if (answer.status === 401 || answer.status === 403) return false;
        if (answer.status !== 200) throw new NodeError('node_unreachable', `The machine answered its status with ${answer.status}`);
        return true;
      },
      renew: async () => { throw new NodeError('node_refused', 'The machine no longer accepts the hub\'s token; add it again'); },
      close: () => undefined,
    },
    policy,
    logger,
  });

  const routeOf = (req: DirectoryRequest & { url?: string; originalUrl?: string }) => nodeRouteOf(req, new URL(String(req.originalUrl ?? req.url), 'http://localhost'), sessions);

  const middleware: RequestHandler = (req, res, next) => {
    const url = new URL(req.originalUrl ?? req.url, 'http://localhost');
    if (refuseRepeatedDirectoryHeader(req, res, url.pathname)) return;
    const route = nodeRouteOf(req, url, sessions);
    if (route === null) {
      const unknownId = unknownSessionIdOf(req, url, sessions);
      if (unknownId === null || !sessions.findHolder) {
        next();
        return;
      }
      void sessions.findHolder(unknownId).catch(() => null).then((holder) => {
        if (holder === null) next();
        else forward(req, res, next, url, { kind: 'node', nodeId: holder, sessionId: unknownId });
      });
      return;
    }
    forward(req, res, next, url, route);
  };

  const forward = (...[req, res, next, url, route]: [...Parameters<RequestHandler>, URL, Exclude<NodeRoute, null>]) => {
    if (route.kind === 'refused') {
      answerFailure(res, route.failure.status, route.failure.code, route.failure.message);
      return;
    }
    const { nodeId: routedNodeId } = route;
    if (!NODE_ID.test(routedNodeId)) {
      answerFailure(res, 404, 'node_not_found', 'There is no such machine.');
      return;
    }
    const method = (req.method ?? 'GET').toUpperCase();
    const refusal = classifyNodeRoute(method, url.pathname);
    if (refusal) {
      answerFailure(res, refusal.status, refusal.code, refusal.message);
      return;
    }
    void (async () => {
      const nodeId = route.sessionId === undefined ? routedNodeId : await sessions.confirmHolder(route.sessionId);
      if (nodeId === null) {
        next();
        return;
      }
      if (!await nodes.isKnown(nodeId)) {
        answerFailure(res, 404, 'node_not_found', 'There is no such machine.');
        return;
      }
      nodes.want(nodeId);
      const reach = nodes.reachOf(nodeId);
      if (reach === 'refused' || reach === 'needs_update') {
        answerFailure(res, 503, 'node_unreachable', 'The machine cannot be reached right now.');
        return;
      }
      if ((isSettingsSdkRoute(url.pathname) || /^\/api\/(?:config\/|provider(?:\/|$))/.test(url.pathname)) && requestedDirectories(req, url).includes(`/nodes/${nodeId}@settings`)) {
        url.searchParams.set('machineOnly', '1');
      }
      for (const field of ['directory', 'location[directory]']) {
        url.searchParams.delete(field, `/nodes/${nodeId}@settings`);
      }
      if (!translateQuery(nodeId, url.searchParams) || !translateDirectoryHeader(req, nodeId)) {
        answerFailure(res, outsideNode.status, outsideNode.code, outsideNode.message);
        return;
      }
      stripCredentialQuery(url);
      delete req.headers[VIA_MESSAGE_HEADER];
      const bodyRoute = bodyRouteOf(method, url.pathname);
      const control = method === 'POST' && /^\/api\/openchamber\/control\/?$/i.test(url.pathname);
      if (control && req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity') {
        answerFailure(res, 415, 'unsupported_encoding', 'Send machine control requests as uncompressed JSON.');
        return;
      }
      let body: Buffer | null = null;
      if ((bodyRoute || control) && !req.readableEnded) {
        const raw = await readBody(req, maxBodyBytes);
        if (raw === null) {
          answerFailure(res, 413, 'body_too_large', 'This request body is larger than the hub reads for a machine.');
          return;
        }
        if (raw.length > 0) {
          let parsed: JsonValue;
          try {
            parsed = JSON.parse(raw.toString('utf8'));
          } catch {
            answerFailure(res, 400, 'invalid_body', 'This request body is not JSON.');
            return;
          }
          const blocked = control && isJsonObject(parsed) && squadArtifactRefusal(parsed.action, parsed.input);
          if (blocked) {
            answerFailure(res, blocked.status, blocked.code, blocked.message);
            return;
          }
          if (control && isJsonObject(parsed) && isJsonObject(parsed.input)
              && (Object.hasOwn(parsed.input, 'remoteOwner') || Object.hasOwn(parsed.input, 'requireSlot'))) {
            answerFailure(res, INTERNAL_NODE_REFUSAL.status, INTERNAL_NODE_REFUSAL.code, INTERNAL_NODE_REFUSAL.message);
            return;
          }
          if (admittedSessionOf(method, url.pathname) !== null) {
            const messageId = promptMessageIdOf(parsed);
            if (messageId) req.headers[VIA_MESSAGE_HEADER] = messageId;
          }
          const translated = bodyRoute ? translateBody(nodeId, bodyRoute, parsed) : { ok: true as const, body: parsed };
          if (!translated.ok) {
            answerFailure(res, outsideNode.status, outsideNode.code, outsideNode.message);
            return;
          }
          body = Buffer.from(JSON.stringify(translated.body), 'utf8');
        } else {
          body = raw;
        }
      }
      const projectRecord = (record: JsonValue) => project(nodeId, record);
      const metadataSessionId = method === 'POST' ? METADATA_WRITE.exec(url.pathname)?.[1] : undefined;
      const adaptMetadata = (payload: JsonValue): JsonValue => {
        if (!isJsonObject(payload) || payload.metadata === undefined) return payload;
        const projected = projectRecord({ id: metadataSessionId, metadata: payload.metadata });
        if (!isJsonObject(projected) || projected.metadata === undefined || projected.metadata === payload.metadata) return payload;
        return { ...payload, viewMetadata: projected.metadata };
      };
      const updatePath = machineUpdatePath(method, url.pathname);
      if (updatePath && !(await nodes.capabilitiesOf(nodeId)).includes(NODE_UPDATE_CAPABILITY)) {
        answerFailure(res, 409, 'needs_update', 'Update OpenChamber on this machine itself once; after that it can be updated from here.');
        return;
      }
      if (isQuotaRoute(url.pathname) && !(await nodes.capabilitiesOf(nodeId)).includes(NODE_QUOTA_CAPABILITY)) {
        answerFailure(res, 409, 'needs_update', 'Update OpenChamber on this machine to see its usage here.');
        return;
      }
      if (isQuotaLimitReset(method, url.pathname) && !(await nodes.capabilitiesOf(nodeId)).includes(NODE_QUOTA_LIMIT_RESETS_CAPABILITY)) {
        answerFailure(res, 409, 'needs_update', 'Update OpenChamber on this machine to see and use its limit resets here.');
        return;
      }
      if (updatePath) {
        for (const field of ['directory', 'location[directory]', 'installId', 'currentVersion']) url.searchParams.delete(field);
        if (method === 'GET') url.searchParams.set('reportUsage', 'false');
      }
      const pathname = updatePath ?? (method === 'GET' && url.pathname === '/api/openchamber/node/version' ? '/api/version' : machineReadPath(method, url.pathname));
      if (pathname === null) return answerFailure(res, 400, 'invalid_path', 'Invalid machine request path.');
      const waitSnapshot = method === 'GET' && WAITS_SNAPSHOT.test(url.pathname);
      const stopSession = method === 'DELETE' ? WAIT_STOP.exec(url.pathname)?.[1] : undefined;
      if (stopSession && sessions.index.sessionDropCode(upstreamKeyOfNode(nodeId), decodeURIComponent(stopSession)) !== null) {
        return answerFailure(res, 409, 'session_id_conflict', 'This session belongs to another server.');
      }
      const bounded = waitSnapshot || stopSession || (method === 'GET' && LATER_PAGES_SNAPSHOT.test(url.pathname));
      const adaptJson = metadataSessionId ? adaptMetadata
        : adaptsAnswer(method, url.pathname) ? adaptSessionAnswer(nodeId, projectRecord)
          : method === 'GET' && STATUS_SNAPSHOT.test(url.pathname) ? nameMachine(nodeId)
            : waitSnapshot ? adaptWaitSnapshot(nodeId, sessions.index) : null;
      await forwarder.forward(req, res, nodeId, pathname, url.search, {
        body,
        adaptJson,
        rewriteAnswer: answerRewriter(nodeId, url.pathname, logger),
        timeoutMs: bounded ? CONTROL_REQUEST_TIMEOUT_MS : undefined,
      });
    })().catch((error) => {
      const failure = describeNodeFailure(error);
      answerFailure(res, failure.status, failure.code, failure.message);
    });
  };

  return {
    middleware,
    routeOf,
    skipsBodyParsing: (req: DirectoryRequest & { url?: string; originalUrl?: string }) => routeOf(req) !== null,
    close: forwarder.close,
  };
}

export type NodeDispatcher = ReturnType<typeof createNodeDispatcher>;
