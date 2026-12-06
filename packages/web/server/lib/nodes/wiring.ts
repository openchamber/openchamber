import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import { z } from 'zod';

import { HUB_CLIENT_KIND } from '../client-auth/hub-clients.js';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import type { JsonValue } from '../event-stream/contracts.js';
import { isJsonObject } from '../event-stream/guards.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { getRemotes, getWorktrees, runGitCommand } from '../git/service.js';
import { createNodeProjectsReader } from '../node-self/projects.js';
import type { NodeProject } from '../node-self/projects.js';
import { registerNodeSelfRoutes } from '../node-self/routes.js';
import { createNodeStatusPublisher } from '../node-self/status-publisher.js';
import { createNodeStatusReader } from '../node-self/status.js';
import { readOpenCodeCatalog } from '../small-model/client.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import { createSpaceFetch } from '../spaces/space-fetch.js';
import type { Application, ExpressFactory, Request, RequestHandler } from '../shared/http-contracts.js';
import { readCappedText } from '../upstreams/event-sources.js';
import { setHubIdentifier } from '../upstreams/own-origin.js';
import { createUpgradeAuthorizer } from '../upstreams/sockets.js';
import type { HubCandidate } from '../upstreams/own-origin.js';
import type { MergedSessionList } from '../upstreams/session-index.js';
import { createNodeDispatcher } from './dispatcher.js';
import { NodeError } from './errors.js';
import { createNodeEventSources } from './events.js';
import type { NodeUiEvent } from './events.js';
import { createNodesHost } from './host.js';
import type { NodesHost } from './host.js';
import type { ExternalEnrollRequest } from './enroll.js';
import type { RelayRoute } from './registry.js';
import { registerNodesRoutes } from './http.js';
import { createNoTransitGuard, skipRemotesForHub } from './no-transit.js';
import { createPreviewListeners, isOnHubComputer } from './preview-listeners.js';
import { composeSocketAdmission, createNodeSockets } from './sockets.js';
import { createTerminalAdmission } from '../terminal/socket-upgrade.js';
import type { TerminalAdmissionOptions } from '../terminal/socket-upgrade.js';
import { TURN_END_EVENT, admissionPatch, admittedSessionOf, createTurnPushGate, createViaRecorder, deliverOnRemote, deliverOnce, pushNow, viaOf } from './push-rule.js';
import type { TurnKind, ViaPatch } from './push-rule.js';
import { createClaimsStore } from './claims-store.js';
import { createNodeRegistry } from './registry.js';
import { createNodeSessions, nodeIdOfUpstreamKey } from './sessions.js';
import { createTurnMessages } from './turn-messages.js';

export const readServerLabel = () => {
  try {
    const name = os.hostname();
    return name.trim().length > 0 ? name.trim() : 'OpenChamber';
  } catch {
    return 'OpenChamber';
  }
};

const openRuntimes = new Set<() => void>();

export const closeMachinesRuntimes = () => {
  for (const close of openRuntimes) close();
  openRuntimes.clear();
};

export const refusesHubClients = (kind: string) => kind === HUB_CLIENT_KIND && areRemoteMachinesBlocked();

const machineSettingsSchema = z.object({
  nodeAgentSlots: z.number().int().min(1).max(64).optional().catch(undefined),
  projects: z.array(z.object({ path: z.string().min(1), label: z.string().optional() }).passthrough().nullable().catch(null)).optional().catch(undefined),
  hiddenModels: z.array(z.object({ providerID: z.string(), modelID: z.string() }).passthrough().nullable().catch(null)).optional().catch(undefined),
}).passthrough();

const readMachineSettings = async <Settings,>(readSettings: () => Promise<Settings>) => {
  const parsed = machineSettingsSchema.safeParse(await readSettings());
  return parsed.success ? parsed.data : { nodeAgentSlots: undefined, projects: undefined, hiddenModels: undefined };
};

const projectEntries = (projects: z.infer<typeof machineSettingsSchema>['projects']) => (projects ?? []).flatMap((entry) => (
  entry ? [{ path: entry.path, label: entry.label?.trim() || null }] : []
));

const readDefaultBranch = async (directory: string) => {
  const result = await runGitCommand(directory, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const value = result.success ? result.stdout.trim() : '';
  return value.startsWith('origin/') ? value.slice('origin/'.length) : null;
};

const MODELS_TTL_MS = 60_000;
const HUB_PROJECTS_TTL_MS = 60_000;
const METADATA_TIMEOUT_MS = 5_000;
const MAX_METADATA_BYTES = 1024 * 1024;

const catalogModelSchema = z.object({ providerID: z.string().min(1), id: z.string().min(1) }).passthrough();

const cached = <Value,>(ttlMs: number, read: () => Promise<Value>) => {
  let value: { at: number; data: Value } | null = null;
  let pending: Promise<Value> | null = null;
  return () => {
    if (value && Date.now() - value.at < ttlMs) return Promise.resolve(value.data);
    pending ??= read().then((data) => {
      value = { at: Date.now(), data };
      return data;
    }).finally(() => { pending = null; });
    return pending;
  };
};

const sleep = (ms: number) => new Promise<void>((resolve) => {
  setTimeout(resolve, ms).unref?.();
});

type GlobalEventHub = ReturnType<typeof createGlobalMessageStreamHub>;
type UpgradeListener = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
type UpgradeAuth = Parameters<typeof createUpgradeAuthorizer>[0] & Pick<TerminalAdmissionOptions, 'tunnelAuthController'>;
type ClientAuthentication = { client?: { clientKind: string | null }; hubServerId?: string | null } | null;
type Metadata = SessionMetadata | undefined;

interface ActiveMachines {
  mergeSessionList: <Payload>(payload: Payload) => Promise<Payload | unknown[] | MergedSessionList>;
  remoteFetch: (remoteKey: string) => ReturnType<ReturnType<typeof createSpaceFetch>> | null;
  gatePush: ReturnType<typeof createTurnPushGate>;
}

let active: ActiveMachines | null = null;

export const mergeMachineSessions = <Payload,>(payload: Payload) => (active ? active.mergeSessionList(payload) : Promise.resolve(payload));
export const openMachineFetch = (remoteKey: string) => active?.remoteFetch(remoteKey) ?? null;
export const gateMachinePush = async <Stamp,>(sessionId: string, remoteKey: string | null, stamp: Stamp, kind: TurnKind, replyId: string | null) => (active ? active.gatePush(sessionId, remoteKey, stamp, kind, replyId) : pushNow);

export interface MachineTurnEnd {
  nodeId: string;
  sessionId: string;
  messageId: string;
  turnId: string;
  kind: TurnKind;
  replyId: string | null;
  announcedAt: number | null;
}

const turnEndListeners = new Set<(turnEnd: MachineTurnEnd) => void>();
export const subscribeMachineTurnEnds = (listener: (turnEnd: MachineTurnEnd) => void) => {
  turnEndListeners.add(listener);
  return () => { turnEndListeners.delete(listener); };
};

const ownTurns = createTurnMessages();
export const stampOwnTurn = (payload: JsonValue) => ownTurns.stamp(payload);

export interface MachinesHubAccess {
  dataDir: string;
  requestNode: NodesHost['request'];
  isKnownNode: NodesHost['isKnown'];
  knownNodes: NodesHost['known'];
  liveOfNode: NodesHost['liveOf'];
  readSessionStates: () => Readonly<Record<string, { status: string }>>;
  getServerId: () => Promise<string | null>;
  readServerLabel: () => string;
  readProjectPaths: () => Promise<{ path: string }[]>;
  addNode: (request: ExternalEnrollRequest) => ReturnType<NodesHost['add']>;
}

export interface MachinesExtension {
  registerRoutes: (app: Application, express: ExpressFactory) => void;
  guard: RequestHandler;
  beforeRelayDial?: (route: RelayRoute) => Promise<void>;
  hiddenSources?: readonly string[];
}

export function createMachinesRuntime<Settings>({ dataDir, version, readSettings, readSessionStates, openCodeClient, getServerId, authenticateClientToken, readSessionMetadata, updateSessionMetadata, globalEventHub, broadcastUiEvent, isSpaceSessionId = () => false, extend }: {
  isSpaceSessionId?: (sessionId: string) => boolean;
  extend?: (hub: MachinesHubAccess) => MachinesExtension;
  authenticateClientToken: (token: string, req: HubCandidate) => Promise<ClientAuthentication>;
  dataDir: string;
  version: string;
  readSettings: () => Promise<Settings>;
  readSessionStates: () => Readonly<Record<string, { status: string }>>;
  openCodeClient: () => SessionClient;
  getServerId: () => Promise<string | null>;
  readSessionMetadata: (sessionId: string) => Promise<Metadata>;
  updateSessionMetadata: (sessionId: string, decide: (current: Metadata) => ViaPatch | null) => Promise<{ changed: boolean }>;
  globalEventHub: GlobalEventHub;
  broadcastUiEvent: (event: NodeUiEvent, options: { remote: boolean }) => void;
}) {
  const directory = path.join(dataDir, 'nodes');
  let hiddenSources: ReadonlySet<string> = new Set();
  const registry = createNodeRegistry({ directory, hiddenSources: () => hiddenSources });
  const hubIdentity = async () => {
    const serverId = await getServerId();
    if (!serverId) throw new Error('This server has no identity yet; try again in a moment');
    return { serverId, label: readServerLabel(), version };
  };
  const installSpec = () => process.env.OPENCHAMBER_NODE_INSTALL_SPEC?.trim() || `@openchamber/web@${version}`;
  const relayClient = { appVersion: version, platform: process.env.OPENCHAMBER_RUNTIME || 'web', beforeDial: (route: RelayRoute) => extension?.beforeRelayDial?.(route) ?? Promise.resolve() };
  const host = createNodesHost({ registry, hubIdentity, controlDirectory: path.join(directory, 'ssh'), installSpec, relayClient, isBlocked: areRemoteMachinesBlocked });

  const readModels = cached(MODELS_TTL_MS, async () => {
    const [catalog, settings] = await Promise.all([readOpenCodeCatalog(null), readMachineSettings(readSettings)]);
    const hidden = new Set((settings.hiddenModels ?? []).flatMap((ref) => (ref ? [`${ref.providerID}/${ref.modelID}`] : [])));
    return catalog.models.flatMap((model) => {
      const parsed = catalogModelSchema.safeParse(model);
      const id = parsed.success ? `${parsed.data.providerID}/${parsed.data.id}` : null;
      return id && !hidden.has(id) ? [id] : [];
    });
  });

  const status = createNodeStatusReader({
    readServerId: getServerId,
    readName: readServerLabel,
    version,
    platform: process.platform,
    readSlotSetting: async () => (await readMachineSettings(readSettings)).nodeAgentSlots ?? null,
    machine: () => ({ cores: os.cpus().length, totalMemoryBytes: os.totalmem() }),
    readSessionStates,
    readSessionParent: async (sessionId) => (await openCodeClient().session.get({ sessionID: sessionId })).parentID ?? null,
    readModels,
  });

  const projects = createNodeProjectsReader({
    readProjects: async () => projectEntries((await readMachineSettings(readSettings)).projects),
    readRemotes: async (projectDirectory) => (await getRemotes(projectDirectory)).map((remote) => ({ name: remote.name, fetchUrl: remote.fetchUrl })),
    readDefaultBranch,
    readWorktrees: async (projectDirectory) => (await getWorktrees(projectDirectory)).map((worktree) => ({ path: worktree.path ?? '', branch: worktree.branch })),
  });
  const hubProjects = cached<NodeProject[]>(HUB_PROJECTS_TTL_MS, projects);

  const hubHolds = (sessionId: string, signal: AbortSignal) => Promise.resolve()
    .then(() => openCodeClient().session.get({ sessionID: sessionId }, { signal }))
    .then(() => true, (error) => (isSessionNotFound(error) ? false : null));
  const sessions = createNodeSessions({ host, readHubProjects: hubProjects, hubHolds, claimsStore: createClaimsStore({ directory }) });
  const dispatcher = createNodeDispatcher({
    nodes: {
      isKnown: host.isKnown,
      reachOf: host.reachOf,
      tokenOf: host.tokenOf,
      want: host.want,
      requester: {
        request: (nodeId, request) => host.request(nodeId, request),
        hostFor: host.hostOf,
        close: () => undefined,
      },
    },
    sessions: { holderOf: sessions.holderOf, confirmHolder: sessions.confirmHolder, findHolder: sessions.findHolder, isConflicting: (sessionId) => sessions.holderOf(sessionId) !== null && isSpaceSessionId(sessionId) },
  });
  const events = createNodeEventSources({
    host,
    sessions,
    hub: globalEventHub,
    broadcastUiEvent: (event) => broadcastUiEvent(event, { remote: true }),
    onTurnEnd: async (nodeId, turnEnd) => {
      if (turnEnd.hub !== await getServerId()) return;
      for (const listener of turnEndListeners) listener({ nodeId, sessionId: turnEnd.sessionId, messageId: turnEnd.messageId, turnId: turnEnd.turnId, kind: turnEnd.kind, replyId: turnEnd.replyId, announcedAt: turnEnd.announcedAt });
    },
  });

  const publisher = createNodeStatusPublisher({ readStatus: status.read, publish: (event) => broadcastUiEvent({ type: event.type, properties: JSON.parse(JSON.stringify(event.properties)) }, { remote: false }) });
  const unsubscribeHubStatus = globalEventHub.subscribeStatus((hubStatus) => {
    if (hubStatus.type === 'connect') sessions.forgetInconclusiveOwners();
  });
  const unsubscribeStatus = globalEventHub.subscribeEvent((event) => {
    for (const translated of event.translated()) if (translated.type === 'session.status') publisher.notify();
  });

  const nodeFetch = createSpaceFetch({
    requestInside: async (nodeId, request) => {
      const answer = await host.request(nodeId, request);
      return Object.assign(answer.body, { statusCode: answer.status });
    },
  });

  const nodeMetadataJson = async (nodeId: string, path: string, body: JsonValue | null = null) => {
    const sent = body === null ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const headers = sent === null ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' };
    const answer = await host.request(nodeId, { method: sent === null ? 'GET' : 'POST', path, headers, body: sent, timeoutMs: METADATA_TIMEOUT_MS });
    if (answer.status !== 200) {
      answer.body.resume();
      throw new Error(`status ${answer.status}`);
    }
    const payload: JsonValue = JSON.parse(await readCappedText(answer.body, MAX_METADATA_BYTES));
    return isJsonObject(payload) ? { metadata: payload.metadata ?? null, conflict: payload.conflict === true } : { metadata: null, conflict: false };
  };
  const metadataPath = (sessionId: string) => `/api/openchamber/sessions/${encodeURIComponent(sessionId)}/metadata`;
  const readNodeMetadata = async (nodeId: string, sessionId: string) => (await nodeMetadataJson(nodeId, metadataPath(sessionId))).metadata;

  const markNode = async (nodeId: string, sessionId: string, messageId: string, turnId: string) => deliverOnRemote({
    messageId,
    turnId,
    hub: await getServerId() ?? '',
    read: () => readNodeMetadata(nodeId, sessionId),
    compareAndSet: async (expected, patch) => {
      const answer = await nodeMetadataJson(nodeId, `${metadataPath(sessionId)}/compare-and-set`, { expected, patch });
      return { conflict: answer.conflict };
    },
  });

  const gatePush = createTurnPushGate({
    ownServerId: getServerId,
    readLocalVia: async (sessionId, messageId) => viaOf(await readSessionMetadata(sessionId), messageId),
    readNodeVia: async (nodeId, sessionId, messageId) => viaOf(await readNodeMetadata(nodeId, sessionId), messageId),
    markLocal: async (sessionId, messageId, turnId) => { await updateSessionMetadata(sessionId, deliverOnce(messageId, 'machine', turnId)); },
    markNode,
    whenAdmitted: ownTurns.whenAdmitted,
    announce: (turnEnd) => broadcastUiEvent({ type: TURN_END_EVENT, properties: { sessionID: turnEnd.sessionId, messageID: turnEnd.messageId, turnID: turnEnd.turnId, kind: turnEnd.kind, hub: turnEnd.hub, replyID: turnEnd.replyId, announcedAt: turnEnd.announcedAt } }, { remote: false }),
    wait: sleep,
  });

  const viaRecorder = createViaRecorder({
    watchEnqueued: ownTurns.watchEnqueued,
    admit: ownTurns.admit,
    writeVia: async (sessionId, via) => { await updateSessionMetadata(sessionId, (current) => admissionPatch(current, via.messageId, via.hub, Date.now())); },
  });

  let urlTokenClientOf: (req: IncomingMessage) => ClientAuthentication | null = () => null;
  const noTransit = createNoTransitGuard({
    hubOfToken: async (token, req) => {
      const authenticated = await authenticateClientToken(token, req);
      return authenticated?.client?.clientKind === HUB_CLIENT_KIND ? { hubServerId: authenticated.hubServerId ?? null } : null;
    },
    hubOfUrlToken: (req) => {
      const issued = urlTokenClientOf(req);
      return issued?.client?.clientKind === HUB_CLIENT_KIND ? { hubServerId: issued.hubServerId ?? null } : null;
    },
    marksHub: (method, pathname) => admittedSessionOf(method, pathname) !== null,
  });

  setHubIdentifier(noTransit.identify);

  const extension = extend?.({
    dataDir,
    requestNode: host.request,
    isKnownNode: host.isKnown,
    knownNodes: host.known,
    liveOfNode: host.liveOf,
    readSessionStates,
    getServerId,
    readServerLabel,
    readProjectPaths: async () => projectEntries((await readMachineSettings(readSettings)).projects).map((project) => ({ path: project.path })),
    addNode: (request) => host.add(request),
  }) ?? null;
  hiddenSources = new Set(extension?.hiddenSources ?? []);

  const routeRemotes = (spaces: RequestHandler): RequestHandler => {
    const remotes = skipRemotesForHub((req, res, local) => spaces(req, res, () => {
      if (areRemoteMachinesBlocked()) local();
      else dispatcher.middleware(req, res, local);
    }));
    const toRemotes: RequestHandler = (req, res, next) => remotes(req, res, () => viaRecorder(req, res, next));
    return (req, res, next) => noTransit.middleware(req, res, () => (extension ? extension.guard(req, res, () => toRemotes(req, res, next)) : toRemotes(req, res, next)));
  };

  const previews = createPreviewListeners({
    openSocket: (nodeId, target) => (areRemoteMachinesBlocked() ? Promise.reject(new NodeError('enterprise_mode', REMOTE_MACHINES_BLOCKED_ERROR)) : host.openSocket(nodeId, target)),
    want: host.want,
  });

  const registerRoutes = (app: Application, express: ExpressFactory, tunnelScope: { classifyRequestScope: (req: Request) => string }) => {
    registerNodeSelfRoutes(app, { readStatus: status.read, readProjects: projects, isActiveClientToken: async (token, req) => Boolean(await authenticateClientToken(token, req)) });
    registerNodesRoutes(app, {
      express,
      getHost: () => (areRemoteMachinesBlocked() ? null : host),
      blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR,
      previews,
      isHubComputer: (req) => isOnHubComputer(req, {
        isLocalScope: () => tunnelScope.classifyRequestScope(req) === 'local',
        isHubCaller: async () => urlTokenClientOf(req)?.client?.clientKind === HUB_CLIENT_KIND || await noTransit.identify(req),
      }),
    });
    extension?.registerRoutes(app, express);
  };

  let closeSockets: () => void = () => undefined;
  const close = () => {
    setHubIdentifier(null);
    previews.closeAll();
    closeSockets();
    events.close();
    publisher.close();
    unsubscribeStatus();
    unsubscribeHubStatus();
    dispatcher.close();
    host.close();
    void sessions.flushClaims();
    active = null;
  };

  active = {
    mergeSessionList: sessions.mergeSessionList,
    remoteFetch: (remoteKey) => {
      const nodeId = nodeIdOfUpstreamKey(remoteKey);
      return nodeId ? nodeFetch(nodeId) : null;
    },
    gatePush,
  };

  openRuntimes.add(close);
  return {
    registerRoutes,
    routeRemotes,
    routeUpgrades: ({ uiAuthController, tunnelAuthController, isRequestOriginAllowed }: UpgradeAuth, listener: UpgradeListener) => {
      urlTokenClientOf = (req) => uiAuthController?.urlAuthClientOf(req) ?? null;
      const authorizeOther = createUpgradeAuthorizer({ uiAuthController, isRequestOriginAllowed });
      const admitTerminal = createTerminalAdmission({ uiAuthController, tunnelAuthController, isRequestOriginAllowed });
      const sockets = createNodeSockets({
        isBlocked: areRemoteMachinesBlocked,
        blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR,
        isKnown: host.isKnown,
        reachOf: host.reachOf,
        want: host.want,
        openSocket: host.openSocket,
        authorize: composeSocketAdmission(admitTerminal, authorizeOther),
      });
      closeSockets = sockets.close;
      return noTransit.guardUpgrade((req, socket, head) => {
        if (!sockets.upgradeHandler(req, socket, head)) listener(req, socket, head);
      });
    },
    skipsBodyParsing: (req: Request) => !areRemoteMachinesBlocked() && dispatcher.skipsBodyParsing(req),
    start: async () => {
      await host.start();
      await events.follow();
    },
    close,
  };
}
