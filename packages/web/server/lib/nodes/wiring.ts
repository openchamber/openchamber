import os from 'node:os';
import { isMachineSignInRoute, isProviderToggle } from './policy.js';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import { z } from 'zod';

import { HUB_CLIENT_KIND, hubStandingOf, type HubStanding } from '../client-auth/hub-clients.js';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import type { JsonValue } from '../event-stream/contracts.js';
import { isJsonObject } from '../event-stream/guards.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { getRemotes, getWorktrees, resolveWorktreeTopLevel, runGitCommand } from '../git/service.js';
import type { SettingsReadOptions } from '../settings/settings-runtime.js';
import type { UpdateSettingsFromDisk } from '../settings/settings-write-queue.js';
import { createDispatchOutboxStore, DISPATCH_OUTBOX_HINT } from '../node-self/outbox.js';
import type { OutboxEntry } from '../node-self/outbox.js';
import { createNodeProjectsReader } from '../node-self/projects.js';
import type { NodeProject } from '../node-self/projects.js';
import { nodeSidebarOf } from '../node-self/sidebar.js';
import { registerNodeWorkflowAgents } from '../node-self/workflow-agents.js';
import type { NodeWorkflowAgentsOptions } from '../node-self/workflow-agents.js';
import { registerHubAgentGate, registerNodeSelfRoutes } from '../node-self/routes.js';
import type { HubCaller } from '../node-self/routes.js';
import { createSlotReservations } from '../node-self/slots.js';
import { machineIcon, seedMachineIcon, type SaveMachineIcon } from '../node-self/machine-icon.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { MachineWork } from '../openchamber-control/remote-children.js';
import { repositoryIdentityOfRemotes } from '../projects/repository-identity.js';
import { getBearerTokenFromRequest } from '../ui-auth/ui-auth.js';
import { createNodeStatusPublisher } from '../node-self/status-publisher.js';
import { createNodeStatusReader } from '../node-self/status.js';
import { openMachineFilePayload } from '../node-self/file-seal.js';
import type { RelayIdentity } from '../relay/identity.js';
import { readOpenCodeCatalog } from '../small-model/client.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import { createSpaceFetch } from '../spaces/space-fetch.js';
import type { Application, ExpressFactory, Request, RequestHandler } from '../shared/http-contracts.js';
import { readCappedText } from '../upstreams/event-sources.js';
import type { UpstreamPending } from '../upstreams/event-sources.js';
import { setHubIdentifier } from '../upstreams/own-origin.js';
import { createUpgradeAuthorizer } from '../upstreams/sockets.js';
import type { HubCandidate } from '../upstreams/own-origin.js';
import type { MergedSessionList } from '../upstreams/session-index.js';
import { autoCandidates } from './auto.js';
import { createDelegation } from './delegation.js';
import { createDelegations } from './delegations.js';
import { createNodeDispatcher } from './dispatcher.js';
import { NodeError } from './errors.js';
import { createMachineFileSealing, type PrepareMachineFileSeal } from './file-sealing.js';
import { createNodeEventSources } from './events.js';
import type { NodeUiEvent } from './events.js';
import { createNodesHost, NODE_SESSION_READ_TIMEOUT_MS } from './host.js';
import type { NodesHost } from './host.js';
import { createHubProjects } from './hub-projects.js';
import type { ExternalEnrollRequest } from './enroll.js';
import type { RelayRoute } from './registry.js';
import { registerNodesRoutes } from './http.js';
import { createNoTransitGuard, skipRemotesForHub } from './no-transit.js';
import { createPreviewListeners, isOnHubComputer } from './preview-listeners.js';
import { createDomainPreviews } from './preview-domain.js';
import { composeSocketAdmission, createNodeSockets } from './sockets.js';
import { createTerminalAdmission } from '../terminal/socket-upgrade.js';
import type { TerminalAdmissionOptions } from '../terminal/socket-upgrade.js';
import { TURN_END_EVENT, admissionPatch, admittedSessionOf, createTurnPushGate, createViaRecorder, deliverOnRemote, deliverOnce, pushNow, viaOf } from './push-rule.js';
import type { TurnKind, ViaPatch } from './push-rule.js';
import { createClaimsStore } from './claims-store.js';
import { trackFinalWrite } from './final-writes.js';
import { createNodeRegistry } from './registry.js';
import { createMachineWork, MACHINE_ACTIONS } from './machine-work.js';
import { createOutboxReader } from './outbox-reader.js';
import { nodeKeyOf } from './paths.js';
import { machineProjectName } from './project-name.js';
import { projectDelegatedEvent, projectDelegatedParent } from './projection.js';
import { createResultDelivery } from './result-delivery.js';
import type { WorkflowAgentResults } from './result-delivery.js';
import { createNodeSessions, nodeIdOfUpstreamKey } from './sessions.js';
import { createSatelliteRuntime } from './satellites-wiring.js';
import { createTurnMessages } from './turn-messages.js';
import { attachMachineAgentPort, createMachineAgentPort } from './workflow-agents.js';
import type { DesktopForward } from './transport.js';

export const readServerLabel = () => {
  try {
    const name = os.hostname();
    return name.trim().length > 0 ? name.trim() : 'OpenChamber';
  } catch {
    return 'OpenChamber';
  }
};

export { refusesClientKindByPolicy } from '../client-auth/client-policy.js';

const openRuntimes = new Set<() => void>();

export const closeMachinesRuntimes = () => {
  for (const close of openRuntimes) close();
  openRuntimes.clear();
};

const machineSettingsSchema = z.object({
  nodeIcon: machineIcon.optional().catch(undefined),
  nodeAgentSlots: z.number().int().min(1).max(64).optional().catch(undefined),
  autoIncludesLocal: z.boolean().optional().catch(undefined),
  projects: z.array(z.object({ id: z.string().optional(), path: z.string().min(1), label: z.string().optional(), icon: z.string().optional().catch(undefined), color: z.string().optional().catch(undefined) }).passthrough().nullable().catch(null)).optional().catch(undefined),
  hiddenModels: z.array(z.object({ providerID: z.string(), modelID: z.string() }).passthrough().nullable().catch(null)).optional().catch(undefined),
}).passthrough();

const readMachineSettings = async <Settings,>(readSettings: () => Promise<Settings>) => {
  const parsed = machineSettingsSchema.safeParse(await readSettings());
  return parsed.success ? parsed.data : { nodeIcon: undefined, nodeAgentSlots: undefined, autoIncludesLocal: undefined, projects: undefined, hiddenModels: undefined };
};

const projectEntries = (projects: z.infer<typeof machineSettingsSchema>['projects']) => (projects ?? []).flatMap((entry) => (
  entry ? [{ ...(entry.id && { id: entry.id }), path: entry.path, label: entry.label?.trim() || null, ...(entry.icon && { icon: entry.icon }), ...(entry.color && { color: entry.color }) }] : []
));

const readDefaultBranch = async (directory: string) => {
  const result = await runGitCommand(directory, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const value = result.success ? result.stdout.trim() : '';
  return value.startsWith('origin/') ? value.slice('origin/'.length) : null;
};

const MODELS_TTL_MS = 60_000;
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
type ClientAuthentication = { client?: { clientKind: string | null; label?: string; deviceName?: string | null; agentsOff?: boolean }; hubServerId?: string | null } | null;
type Metadata = SessionMetadata | undefined;

interface ActiveMachines {
  hostPageLimit: (limit: number) => number;
  mergeSessionList: <Payload>(payload: Payload, limit?: number, machineId?: string) => Promise<Payload | unknown[] | MergedSessionList>;
  remoteFetch: (remoteKey: string) => ReturnType<ReturnType<typeof createSpaceFetch>> | null;
  projectNameOf: (remoteKey: string, directory: string) => Promise<string>;
  machineNameOf: (remoteKey: string) => Promise<string>;
  gatePush: ReturnType<typeof createTurnPushGate>;
  machineWork: MachineWork;
  hubCallerOf: (req: IncomingMessage) => Promise<HubCaller | null>;
  hubStandingOf: (req: IncomingMessage) => Promise<HubStanding>;
  outbox: ReturnType<typeof createDispatchOutboxStore>;
  hasMachinesForAgents: () => Promise<boolean>;
}

let active: ActiveMachines | null = null;
export const hasMachinesForAgents = () => active?.hasMachinesForAgents() ?? Promise.resolve(false);
export const machineAwareHostLimit = (limit: number) => active?.hostPageLimit(limit) ?? limit;

export const mergeMachineSessions = <Payload,>(payload: Payload, limit?: number, machineId?: string) => (active ? active.mergeSessionList(payload, limit, machineId) : Promise.resolve(payload));
export const openMachineFetch = (remoteKey: string) => active?.remoteFetch(remoteKey) ?? null;
export const nameMachineProject = (remoteKey: string, directory: string) => active?.projectNameOf(remoteKey, directory) ?? machineProjectName([], async () => [], directory);
export const nameMachine = (remoteKey: string) => active?.machineNameOf(remoteKey) ?? Promise.resolve('');
export const gateMachinePush = async <Stamp,>(sessionId: string, remoteKey: string | null, stamp: Stamp, kind: TurnKind, replyId: string | null) => (active ? active.gatePush(sessionId, remoteKey, stamp, kind, replyId) : pushNow);
export const identifyHubCaller = (req: IncomingMessage) => active?.hubCallerOf(req) ?? Promise.resolve(null);
export const identifyHubStanding = (req: IncomingMessage): Promise<HubStanding> => active?.hubStandingOf(req) ?? Promise.resolve('revoked');
export const machineOutbox = () => active?.outbox ?? null;
export const writeOutboxEntry = (entry: OutboxEntry) => {
  const outbox = machineOutbox();
  return outbox ? outbox.write(entry) : Promise.reject(new Error('The outbox for other machines is not ready yet'));
};

let workflowAgentResults: WorkflowAgentResults | null = null;
export const setWorkflowAgentResultHandler = (handler: WorkflowAgentResults | null) => { workflowAgentResults = handler; };

let satellites: SatelliteHooks = { stateOf: () => null };
export const setSatelliteHooks = (hooks: SatelliteHooks) => { satellites = hooks; };

const NO_MACHINES = 'Other machines are not available on this server';

export interface SatelliteHooks {
  stateOf: (nodeId: string, identity: string) => string | null;
}
export const machineWork: MachineWork = {
  route: (action, input, contextDirectory, options, here) => {
    if (active) return active.machineWork.route(action, input, contextDirectory, options, here);
    const target = z.object({ kind: z.string() }).safeParse(input.target).data?.kind;
    if (MACHINE_ACTIONS.has(action) || (target !== undefined && target !== 'local')) return Promise.reject(new OpenChamberControlError(NO_MACHINES, 503));
    return here();
  },
  reserveSlot: () => (active ? active.machineWork.reserveSlot() : Promise.reject(new OpenChamberControlError(NO_MACHINES, 503))),
};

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
  demandNodeStatus: NodesHost['demandStatus'];
  rereadNodeProjects: NodesHost['rereadProjects'];
  prepareMachineFileSeal: PrepareMachineFileSeal;
  getRelayIdentity: () => Promise<RelayIdentity>;
  openMachineFilePayload: (sealed: string, purpose: string) => ReturnType<typeof openMachineFilePayload>;
  readSessionStates: () => Readonly<Record<string, { status: string }>>;
  getServerId: () => Promise<string | null>;
  readServerLabel: () => string;
  readProjectPaths: () => Promise<{ path: string }[]>;
  addNode: (request: ExternalEnrollRequest) => ReturnType<NodesHost['add']>;
}

export interface MachinesExtension {
  registerRoutes: (app: Application, express: ExpressFactory) => void;
  guard: RequestHandler;
  close?: () => void;
  beforeRelayDial?: (route: RelayRoute) => Promise<void>;
  renewAccountNode?: ((id: string, serverId: string) => ReturnType<NodesHost['retry']>) | undefined;
  hiddenSources?: readonly string[];
}

export function createMachinesRuntime<Settings>({ dataDir, pendingWorkflowNodes, watchReports, onSessionReport, version, readSettings, readSessionStates, openCodeClient, getServerId, getRelayIdentity, authenticateClientToken, agentsOff, readSessionMetadata, updateSessionMetadata, globalEventHub, broadcastUiEvent, publishedStatus, seedPendingRequests = () => undefined, isSpaceSessionId = () => false, buildOpenCodeUrl, getOpenCodeAuthHeaders, isSessionArchived = () => false, writeSlotSetting = async () => { throw new Error('This server cannot change its agent slots'); }, updateSettings = async () => { throw new Error('This server cannot register projects'); }, desktopForward = null, subscribeSettingsChanges = () => () => undefined, saveMachineIcon, chatsRoots = () => [], extend }: {
  saveMachineIcon: SaveMachineIcon;
  watchReports?: Parameters<typeof createResultDelivery>[0]['watchReports'];
  onSessionReport?: Parameters<typeof createResultDelivery>[0]['onSessionReport'];
  pendingWorkflowNodes?: () => Promise<Set<string>>;
  updateSettings?: UpdateSettingsFromDisk;
  desktopForward?: DesktopForward | null;
  subscribeSettingsChanges?: (listener: (change: { changedKeys: readonly string[] }) => void) => () => void;
  isSpaceSessionId?: (sessionId: string) => boolean;
  chatsRoots?: () => readonly string[];
  extend?: (hub: MachinesHubAccess) => MachinesExtension;
  buildOpenCodeUrl: (route: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  isSessionArchived?: (sessionId: string) => boolean | Promise<boolean>;
  writeSlotSetting?: (total: number) => Promise<void>;
  authenticateClientToken: (token: string, req: HubCandidate) => Promise<ClientAuthentication>;
  agentsOff?: { hubs: () => Promise<string[]>; subscribe: (listener: () => void) => () => void };
  dataDir: string;
  version: string;
  readSettings: (options?: SettingsReadOptions) => Promise<Settings>;
  readSessionStates: () => Readonly<Record<string, { status: string }>>;
  openCodeClient: () => SessionClient;
  getServerId: () => Promise<string | null>;
  getRelayIdentity: () => Promise<RelayIdentity>;
  readSessionMetadata: (sessionId: string) => Promise<Metadata>;
  updateSessionMetadata: (sessionId: string, decide: (current: Metadata) => ViaPatch | null) => Promise<{ changed: boolean }>;
  globalEventHub: GlobalEventHub;
  broadcastUiEvent: (event: NodeUiEvent, options: { remote: boolean }) => void;
  publishedStatus?: (nodeId: string, sessionId: string, status: string, readStartedAt: number) => boolean;
  seedPendingRequests?: (nodeId: string, pending: UpstreamPending, readStartedAt: number) => boolean | void;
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
  const host = createNodesHost({ registry, hubIdentity, controlDirectory: path.join(directory, 'ssh'), installSpec, relayClient, forward: desktopForward, isBlocked: areRemoteMachinesBlocked, satelliteView: (node, status) => satelliteRuntime.views(node, status) });

  const readModels = cached(MODELS_TTL_MS, async () => {
    const [catalog, settings] = await Promise.all([readOpenCodeCatalog(null), readMachineSettings(readSettings)]);
    const hidden = new Set((settings.hiddenModels ?? []).flatMap((ref) => (ref ? [`${ref.providerID}/${ref.modelID}`] : [])));
    return catalog.models.flatMap((model) => {
      const parsed = catalogModelSchema.safeParse(model);
      const id = parsed.success ? `${parsed.data.providerID}/${parsed.data.id}` : null;
      return id && !hidden.has(id) ? [id] : [];
    });
  });

  const reservations = createSlotReservations();
  const readIcon = () => readMachineSettings(readSettings).then(settings => settings.nodeIcon).catch(() => undefined);
  let currentIcon = readIcon();
  const status = createNodeStatusReader({
    readIcon: () => currentIcon,
    reservations,
    readServerId: getServerId,
    readName: readServerLabel,
    version,
    platform: process.platform,
    readSlotSetting: async () => (await readMachineSettings(readSettings)).nodeAgentSlots ?? null,
    machine: () => ({ cores: os.availableParallelism(), totalMemoryBytes: os.totalmem() }),
    readSessionStates,
    readSessionParent: async (sessionId) => (await openCodeClient().session.get({ sessionID: sessionId })).parentID ?? null,
    readModels,
    readSatellite: () => satelliteRuntime.status(),
    ...(agentsOff && { readAgentsOff: agentsOff.hubs }),
  });

  const projects = createNodeProjectsReader({
    readProjects: async () => projectEntries((await readMachineSettings(readSettings)).projects),
    readRemotes: async (projectDirectory) => (await getRemotes(projectDirectory)).map((remote) => ({ name: remote.name, fetchUrl: remote.fetchUrl })),
    readPrefix: async (projectDirectory) => (await resolveWorktreeTopLevel(projectDirectory)).prefix,
    readDefaultBranch,
    readWorktrees: async (projectDirectory) => (await getWorktrees(projectDirectory)).flatMap(({ path, branch, title, pinnedAt, pinList }) =>
      path ? [{ path, branch, ...(title && { title }), ...(pinnedAt !== undefined && { pinnedAt }), ...(pinList && { pinList }) }] : []),
  });
  const readProjectPaths = async () => projectEntries((await readMachineSettings(readSettings)).projects).map((project) => ({ path: project.path }));
  const hubProjects = createHubProjects<NodeProject>({
    readPaths: async () => (await readProjectPaths()).map((project) => project.path),
    readProjects: projects,
    onChange: async () => {
      if (areRemoteMachinesBlocked()) return;
      for (const node of await host.known()) events.reread(node.id);
    },
  });
  const unsubscribeSettings = subscribeSettingsChanges((change) => {
    if (change.changedKeys.includes('nodeIcon')) {
      currentIcon = readIcon();
      publisher.notify();
    }
    if (!change.changedKeys.includes('projects')) return;
    hubProjects.projectsSaved().catch((error: Error) => { console.warn(`[nodes] the hub's projects could not be read: ${error.message}`); });
  });
  const delegations = createDelegations({ directory });
  const parentOn = (nodeId: string) => (sessionId: string) => delegations.find(nodeId, sessionId)?.parentSessionId ?? null;

  const hubHolds = (sessionId: string, signal: AbortSignal) => Promise.resolve()
    .then(() => openCodeClient().session.get({ sessionID: sessionId }, { signal }))
    .then(() => true, (error) => (isSessionNotFound(error) ? false : null));
  const projectSession = (nodeId: string, record: JsonValue) => projectDelegatedParent(record, parentOn(nodeId));
  const sessions = createNodeSessions({
    host, hubName: () => readServerLabel().replace(/\.local$/i, ''), readHubProjects: hubProjects.read, hubHolds, claimsStore: createClaimsStore({ directory }), project: projectSession,
    onListChange: (nodeId) => globalEventHub.injectEvent({
      directory: 'global', nodeId, payload: { type: 'openchamber:node-stream', properties: { nodeId, state: 'list' } },
    }),
  });
  const dispatcher = createNodeDispatcher({
    project: projectSession,
    nodes: {
      isKnown: host.isKnown,
      reachOf: host.reachOf,
      capabilitiesOf: async (nodeId) => host.liveOf(nodeId).status?.capabilities ?? (await host.known()).find((node) => node.id === nodeId)?.last?.capabilities ?? [],
      tokenOf: host.tokenOf,
      want: host.want,
      requester: {
        request: (nodeId, request) => host.request(nodeId, request.method === 'GET' && /^\/api\/(?:openchamber\/node\/status|version|session\/[^/?]+(?:\/(?:message|inbox))?)(?:\?|$)/.test(request.path)
          ? { ...request, timeoutMs: NODE_SESSION_READ_TIMEOUT_MS } : request),
        hostFor: host.hostOf,
        close: () => undefined,
      },
    },
    sessions: { index: sessions.index, holderOf: sessions.holderOf, confirmHolder: sessions.confirmHolder, findHolder: sessions.findHolder, isConflicting: (sessionId) => sessions.holderOf(sessionId) !== null && isSpaceSessionId(sessionId) },
  });
  const delegation = createDelegation({
    host,
    delegations,
    readIdentity: async (projectDirectory) => repositoryIdentityOfRemotes(await getRemotes(projectDirectory)),
  });
  const outboxReader = createOutboxReader({
    pendingWorkflowNodes,
    host,
    delegations,
    callJson: delegation.callJson,
    deliver: createResultDelivery({ buildOpenCodeUrl, getOpenCodeAuthHeaders, isSessionArchived, watchReports, onSessionReport, workflowAgents: () => workflowAgentResults }),
  });
  let onPending: ((node: string) => void) | undefined;
  const events = createNodeEventSources({
    host: {
      ...host,
      acceptStatus: (nodeId, value) => host.acceptStatus(nodeId, value) && (satelliteRuntime.observe(nodeId), true),
      setControlConnected: (nodeId, connected) => {
        host.setControlConnected(nodeId, connected);
        if (connected) satelliteRuntime.observe(nodeId, true);
      },
    },
    sessions,
    hub: globalEventHub,
    project: (nodeId, payload) => projectDelegatedEvent(payload, parentOn(nodeId)),
    seedPending: (node, pending, at) => {
      const changed = seedPendingRequests(node, pending, at);
      onPending?.(node);
      return changed;
    },
    publishedStatus,
    onOutbox: (nodeId) => { void outboxReader.drain(nodeId); },
    broadcastUiEvent: (event) => broadcastUiEvent(event, { remote: true }),
    onTurnEnd: async (nodeId, turnEnd) => {
      if (turnEnd.hub !== await getServerId()) return;
      for (const listener of turnEndListeners) listener({ nodeId, sessionId: turnEnd.sessionId, messageId: turnEnd.messageId, turnId: turnEnd.turnId, kind: turnEnd.kind, replyId: turnEnd.replyId, announcedAt: turnEnd.announcedAt });
    },
  });

  const outbox = createDispatchOutboxStore({ dataDir, onWrite: (hub) => broadcastUiEvent({ type: DISPATCH_OUTBOX_HINT, properties: { hub } }, { remote: false }) });
  const reserveSlot = async () => {
    const reservation = await status.reserveSlot();
    publisher.notify();
    return { bind: reservation.bind, release: () => { reservation.release(); publisher.notify(); } };
  };
  const autoSources = {
    satelliteStateOf: (nodeId: string, identity: string) => satellites.stateOf(nodeId, identity),
    askStatus: async (nodeId: string, timeoutMs: number) => {
      const live = host.liveOf(nodeId);
      if (live.reach !== 'online' || live.projects === null) return host.demandStatus(nodeId, timeoutMs);
      const answer = await delegation.callJson(nodeId, { method: 'GET', path: '/api/openchamber/node/status', timeoutMs });
      return host.acceptStatus(nodeId, answer) ? host.liveOf(nodeId).status : null;
    },
    local: async () => {
      const [settings, slots, models] = await Promise.all([readMachineSettings(readSettings), status.readSlots(), readModels().catch(() => null)]);
      return { included: settings.autoIncludesLocal !== false, free: slots.free, total: slots.total, models };
    },
  };
  const agentSources = { ...autoSources, agentsOf: getServerId };
  const machineWorkRouter = createMachineWork({
    host,
    delegation,
    delegations,
    holderOf: sessions.findHolder,
    autoSources: agentSources,
    reserveLocalSlot: reserveSlot,
    localName: readServerLabel,
    blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR,
    reread: (nodeId) => {
      sessions.invalidate(nodeId);
      events.reread(nodeId);
    },
  });
  attachMachineAgentPort(createMachineAgentPort({ host, delegation, autoSources: agentSources, localName: readServerLabel, drain: (nodeId) => { void outboxReader.drain(nodeId); } }));
  const clientOf = async (req: IncomingMessage) => {
    const token = getBearerTokenFromRequest(req);
    return token ? authenticateClientToken(token, req) : null;
  };
  const hubCallerOf = async (req: IncomingMessage): Promise<HubCaller | null> => {
    const authenticated = await clientOf(req);
    if (authenticated?.client?.clientKind !== HUB_CLIENT_KIND || !authenticated.hubServerId) return null;
    return { hub: authenticated.hubServerId, hubLabel: authenticated.client.deviceName || authenticated.client.label || 'another OpenChamber' };
  };

  const publisher = createNodeStatusPublisher({ readStatus: status.read, publish: (event) => broadcastUiEvent({ type: event.type, properties: JSON.parse(JSON.stringify(event.properties)) }, { remote: false }) });
  void currentIcon.then(icon => icon || !saveMachineIcon ? undefined : seedMachineIcon(saveMachineIcon))
    .catch(() => console.warn('[nodes] Could not save the initial machine icon'));
  const prepareMachineFileSeal = createMachineFileSealing({ registry, request: host.request });
  const satelliteRuntime = createSatelliteRuntime({ dataDir, readSettings, updateSettings, readOwnProjects: projects, known: registry.list, update: registry.update, liveOf: host.liveOf, prepareMachineFileSeal, getRelayIdentity, request: host.request, want: host.want, hubOf: hubCallerOf, onChange: () => publisher.notify() });
  const unsubscribeSatellite = host.onChange((nodeId) => {
    if (host.reachOf(nodeId) === 'online') satelliteRuntime.observe(nodeId, true);
    else satelliteRuntime.forget(nodeId);
  });
  setSatelliteHooks(satelliteRuntime.hooks);
  const unsubscribeHubStatus = globalEventHub.subscribeStatus((hubStatus) => {
    if (hubStatus.type === 'connect') sessions.forgetInconclusiveOwners();
  });
  const unsubscribeAgentsOff = agentsOff?.subscribe(() => publisher.notify());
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
    marksHub: (method, pathname) => admittedSessionOf(method, pathname) !== null || isMachineSignInRoute(method, pathname) || isProviderToggle(method, pathname)
      || /^\/api\/(?:browser-control\/|openchamber\/secret\/)/i.test(pathname)
      || /^\/api\/routing(?:\/|$)/i.test(pathname)
      || /^\/api\/quota\/(?:credentials(?:\/|$)|[^/]+\/(?:gift-reset|limit-resets?)(?:\/|$))/i.test(pathname)
      || /^\/api\/config\/plugins(?:\/|$)/i.test(pathname)
      || /^\/api\/(?:provider\/[^/]+\/source|config(?:\/mcp(?:\/[^/]+)?)?)\/?$/i.test(pathname),
  });

  setHubIdentifier(noTransit.identify);

  const extension = extend?.({
    dataDir,
    requestNode: host.request,
    isKnownNode: host.isKnown,
    knownNodes: host.known,
    liveOfNode: host.liveOf,
    demandNodeStatus: host.demandStatus,
    rereadNodeProjects: host.rereadProjects,
    prepareMachineFileSeal,
    getRelayIdentity,
    openMachineFilePayload: async (sealed, purpose) => openMachineFilePayload(await getRelayIdentity(), sealed, purpose),
    readSessionStates,
    getServerId,
    readServerLabel,
    readProjectPaths,
    addNode: (request) => host.add(request),
  }) ?? null;
  hiddenSources = new Set(extension?.hiddenSources ?? []);

  const routeRemotes = (spaces: RequestHandler): RequestHandler => {
    const remotes = skipRemotesForHub((req, res, local) => spaces(req, res, () => {
      if (!areRemoteMachinesBlocked()) return dispatcher.middleware(req, res, local);
      if (dispatcher.routeOf(req) !== null) {
        res.status(403).json({ error: REMOTE_MACHINES_BLOCKED_ERROR, code: 'enterprise_mode' });
        return;
      }
      local();
    }));
    const toRemotes: RequestHandler = (req, res, next) => remotes(req, res, () => viaRecorder(req, res, next));
    return (req, res, next) => noTransit.middleware(req, res, () => (extension ? extension.guard(req, res, () => toRemotes(req, res, next)) : toRemotes(req, res, next)));
  };

  const previews = createPreviewListeners({
    openSocket: (nodeId, target) => (areRemoteMachinesBlocked() ? Promise.reject(new NodeError('enterprise_mode', REMOTE_MACHINES_BLOCKED_ERROR)) : host.openSocket(nodeId, target)),
    want: host.want,
  });
  const domainPreviews = createDomainPreviews(previews, async () => {
    const settings = await readSettings();
    return z.object({ machinePreviewDomain: z.string() }).safeParse(settings).data?.machinePreviewDomain;
  });

  const chooseAuto = async (project: string, model: string | null) => {
    const identity = await delegation.callerIdentity(project);
    const { candidates: [first], passed } = await autoCandidates({ ...autoSources, nodes: host.known, liveOf: host.liveOf }, { identity, model, localName: readServerLabel(), caller: 'person' });
    if (!first) return { target: null, passed };
    if (first.kind === 'local') return { target: { kind: 'local' as const }, directory: project, passed };
    const folder = host.liveOf(first.node.id).projects?.find((entry) => entry.identity === identity);
    return { target: { kind: 'node' as const, nodeId: first.node.id, name: first.node.name }, directory: folder ? nodeKeyOf(first.node.id, folder.directory) : null, passed };
  };

  let workflowAgents: ReturnType<typeof registerNodeWorkflowAgents> | undefined;
  const registerRoutes = (app: Application, express: ExpressFactory, tunnelScope: { classifyRequestScope: (req: Request) => string }, workflow: Pick<NodeWorkflowAgentsOptions, 'sessions' | 'schemaEnabled' | 'holdAnswer' | 'poolMailbox'>) => {
    const agentsOffFor = async (req: Request) => (await clientOf(req))?.client?.agentsOff;
    registerHubAgentGate(app, agentsOffFor, express);
    workflowAgents = registerNodeWorkflowAgents(app, { ...workflow, dataDir, hubOf: hubCallerOf, agentsOff: agentsOffFor, outbox: () => outbox, reserveSlot });
    registerNodeSelfRoutes(app, {
      chatsRoots,
      readStatus: status.read, readProjects: projects, readSidebar: async () => nodeSidebarOf(await readSettings({ surface: process.env.OPENCHAMBER_RUNTIME === 'desktop' ? 'desktop' : 'web' })),
      isActiveClientToken: async (token, req) => Boolean(await authenticateClientToken(token, req)), hubOf: hubCallerOf, agentsOff: agentsOffFor, outbox, writeSlotSetting,
      writeIcon: async icon => { await saveMachineIcon(() => ({ nodeIcon: icon })); },
    });
    registerNodesRoutes(app, {
      express,
      getHost: () => (areRemoteMachinesBlocked() ? null : host),
      blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR,
      previews,
      domainPreviews,
      isHubCaller: async (req) => urlTokenClientOf(req)?.client?.clientKind === HUB_CLIENT_KIND || Boolean(await noTransit.identify(req)),
      setSlots: async (nodeId, total) => { await delegation.callJson(nodeId, { method: 'PUT', path: '/api/openchamber/node/slots', body: { total }, timeoutMs: METADATA_TIMEOUT_MS }); },
      setIcon: async (nodeId, icon) => {
        const answer = await delegation.callJson(nodeId, { method: 'PUT', path: '/api/openchamber/node/icon', body: { icon }, timeoutMs: METADATA_TIMEOUT_MS });
        z.object({ icon: z.literal(icon) }).parse(answer);
        host.acceptIcon(nodeId, icon);
      },
      chooseAuto,
      localName: readServerLabel,
      renewAccountNode: extension?.renewAccountNode,
      isHubComputer: (req) => isOnHubComputer(req, {
        isLocalScope: () => tunnelScope.classifyRequestScope(req) === 'local',
        isHubCaller: async () => urlTokenClientOf(req)?.client?.clientKind === HUB_CLIENT_KIND || await noTransit.identify(req),
      }),
    });
    satelliteRuntime.registerRoutes(app, express);
    extension?.registerRoutes(app, express);
  };

  let closeSockets: () => void = () => undefined;
  const close = () => {
    extension?.close?.();
    setHubIdentifier(null);
    attachMachineAgentPort(null);
    workflowAgents?.close();
    outboxReader.close();
    previews.closeAll();
    domainPreviews.close();
    closeSockets();
    events.close();
    publisher.close();
    unsubscribeStatus();
    unsubscribeAgentsOff?.();
    unsubscribeHubStatus();
    dispatcher.close();
    unsubscribeSatellite();
    unsubscribeSettings();
    host.close();
    satelliteRuntime.close();
    setSatelliteHooks({ stateOf: () => null });
    trackFinalWrite(sessions.flushClaims());
    active = null;
  };

  active = {
    mergeSessionList: sessions.mergeSessionList,
    hostPageLimit: sessions.hostPageLimit,
    remoteFetch: (remoteKey) => {
      const nodeId = nodeIdOfUpstreamKey(remoteKey);
      return nodeId ? nodeFetch(nodeId) : null;
    },
    projectNameOf: async (remoteKey, directory) => {
      const nodeId = nodeIdOfUpstreamKey(remoteKey);
      return machineProjectName(nodeId ? host.liveOf(nodeId).projects ?? [] : [], hubProjects.read, directory);
    },
    machineNameOf: async (remoteKey) => {
      const nodeId = nodeIdOfUpstreamKey(remoteKey);
      return nodeId ? host.nameOf(nodeId) : '';
    },
    gatePush,
    machineWork: { route: (action, input, contextDirectory, options, here) => machineWorkRouter.route(action, input, { contextSessionId: options.contextSessionId ?? null, contextDirectory: z.string().min(1).safeParse(contextDirectory).data ?? null }, here), reserveSlot },
    hubCallerOf,
    hubStandingOf: async (req) => hubStandingOf(await clientOf(req)),
    outbox,
    hasMachinesForAgents: async () => !areRemoteMachinesBlocked() && (await host.known()).some((node) => node.agents),
  };

  openRuntimes.add(close);
  return {
    registerRoutes,
    teamDelegations: delegations.team,
    loadTeam: delegations.load,
    observePending: (listener: (node: string) => void) => { onPending = listener; },
    teamParent: (nodeId: string, sessionId: string) => {
      const entry = delegations.find(nodeId, sessionId);
      return entry && entry.owned !== false && entry.recipient.kind === 'session' ? entry.parentSessionId : null;
    },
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
        want: host.open,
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
      await satelliteRuntime.start();
      await host.start();
      await events.follow();
      await outboxReader.sweep().catch((error: Error) => { console.warn(`[nodes] the delegation registry could not be read: ${error.message}`); });
    },
    close,
  };
}
