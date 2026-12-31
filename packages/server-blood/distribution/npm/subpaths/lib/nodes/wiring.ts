import { stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { HUB_CLIENT_KIND, hubStandingOf } from '../client-auth/hub-clients.js';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { isJsonObject } from '../event-stream/guards.js';
import { getRemotes, getWorktrees, resolveWorktreeTopLevel, runGitCommand } from '../git/service.js';
import { openMachineFilePayload } from '../node-self/file-seal.js';
import { machineIcon, seedMachineIcon } from '../node-self/machine-icon.js';
import { createDispatchOutboxStore, DISPATCH_OUTBOX_HINT } from '../node-self/outbox.js';
import { createNodeProjectsReader } from '../node-self/projects.js';
import { activityOf, createResourceReader } from '../node-self/resources.js';
import { registerHubAgentGate, registerNodeSelfRoutes } from '../node-self/routes.js';
import { nodeSidebarOf } from '../node-self/sidebar.js';
import { createSlotReservations } from '../node-self/slots.js';
import { createNodeStatusPublisher } from '../node-self/status-publisher.js';
import { createNodeStatusReader } from '../node-self/status.js';
import { registerNodeWorkflowAgents } from '../node-self/workflow-agents.js';
import { controlErrorFields, OpenChamberControlError } from '../openchamber-control/error.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import { repositoryIdentityOfRemotes } from '../projects/repository-identity.js';
import { readOpenCodeCatalog } from '../small-model/client.js';
import { createSpaceFetch } from '../spaces/space-fetch.js';
import { createTerminalAdmission } from '../terminal/socket-upgrade.js';
import { getBearerTokenFromRequest } from '../ui-auth/bearer-token.js';
import { readCappedText } from '../upstreams/event-sources.js';
import { setHubIdentifier } from '../upstreams/own-origin.js';
import { createUpgradeAuthorizer } from '../upstreams/sockets.js';
import { autoCandidates } from './auto.js';
import { createClaimsStore } from './claims-store.js';
import { createDelegation } from './delegation.js';
import { createDelegations } from './delegations.js';
import { createNodeDispatcher } from './dispatcher.js';
import { createDraftChooser } from './draft-chooser.js';
import { NodeError } from './errors.js';
import { createNodeEventSources } from './events.js';
import { createMachineFileSealing } from './file-sealing.js';
import { trackFinalWrite } from './final-writes.js';
import { createNodesHost, NODE_SESSION_READ_TIMEOUT_MS } from './host.js';
import { registerNodesRoutes } from './http.js';
import { createHubProjects } from './hub-projects.js';
import { createMachineWork, MACHINE_ACTIONS } from './machine-work.js';
import { createNoTransitGuard, skipRemotesForHub } from './no-transit.js';
import { createOutboxReader } from './outbox-reader.js';
import { nodeKeyOf } from './paths.js';
import { marksHubRoute } from './policy.js';
import { createDomainPreviews } from './preview-domain.js';
import { createPreviewListeners, isOnHubComputer } from './preview-listeners.js';
import { machineProjectName } from './project-name.js';
import { projectDelegatedEvent, projectDelegatedParent } from './projection.js';
import { admissionPatch, createTurnPushGate, createViaRecorder, deliverOnce, deliverOnRemote, pushNow, TURN_END_EVENT, viaOf } from './push-rule.js';
import { createNodeRegistry } from './registry.js';
import { createResultDelivery } from './result-delivery.js';
import { createSatelliteRuntime } from './satellites-wiring.js';
import { createNodeSessions, nodeIdOfUpstreamKey } from './sessions.js';
import { composeSocketAdmission, createNodeSockets } from './sockets.js';
import { createTurnMessages } from './turn-messages.js';
import { attachMachineAgentPort, createMachineAgentPort } from './workflow-agents.js';
import type { IncomingMessage } from 'node:http';
import type { JsonValue } from '../../../contracts/lib/event-stream/contracts.js';
import type { MachineIcon } from '../node-self/machine-icon.js';
import type { NodeProject } from '../../../contracts/lib/node-self/projects.js';
import type { HubCaller } from '../../../contracts/lib/node-self/routes.js';
import type { MachineWork } from '../../../contracts/lib/openchamber-control/remote-children.js';
import type { WorkflowAgentResults } from '../../../contracts/lib/nodes/result-delivery.js';
import type { Request, RequestHandler } from '../shared/http-contracts.js';
import type { RelayRoute } from './registry.js';
import type * as API from '../../../contracts/lib/nodes/wiring.js';
export type * from '../../../contracts/lib/nodes/wiring.js';
export { refusesClientKindByPolicy } from '../client-auth/client-policy.js';

type Deps = Parameters<typeof API.createMachinesRuntime>[0];
type MetadataChange = Parameters<Parameters<typeof deliverOnRemote>[0]['compareAndSet']>;
type Client = Awaited<ReturnType<Deps['authenticateClientToken']>>;
type Active = {
  hostPageLimit: typeof API.machineAwareHostLimit; mergeSessionList: typeof API.mergeMachineSessions; remoteFetch: typeof API.openMachineFetch;
  projectNameOf: typeof API.nameMachineProject; machineNameOf: typeof API.nameMachine; gatePush: typeof API.gateMachinePush;
  route: MachineWork['route']; ownerOf: NonNullable<MachineWork['ownerOf']>; start: typeof API.machineWork.reserveSlot; track: typeof API.machineWork.trackStart; hubCallerOf: typeof API.identifyHubCaller;
  hubStandingOf: typeof API.identifyHubStanding; outbox: ReturnType<typeof createDispatchOutboxStore>; hasMachines: typeof API.hasMachinesForAgents;
};
const optional = z.string().optional().catch(undefined);
const project = z.object({ id: z.string().optional(), path: z.string().min(1), label: z.string().optional(), icon: optional, color: optional });
const model = z.object({ providerID: z.string(), modelID: z.string() });
const machineSettings = z.object({
  nodeIcon: machineIcon.optional().catch(undefined), nodeAgentSlots: z.number().int().min(1).max(64).optional().catch(undefined),
  nodeProjectsRoot: optional, autoIncludesLocal: z.boolean().optional().catch(undefined), projects: z.array(project.nullable().catch(null)).optional().catch(undefined),
  hiddenModels: z.array(model.nullable().catch(null)).optional().catch(undefined),
});
const catalogModel = z.object({ providerID: z.string().min(1), id: z.string().min(1) });
const targetKind = z.object({ kind: z.string() });
const previewDomain = z.object({ machinePreviewDomain: z.string() });
const folderText = z.string().min(1);
const metadataTime = 5000;
const statusPath = '/api/openchamber/node/status';
const slowReads = /^\/api\/(?:openchamber\/node\/status|version|session\/[^/?]+(?:\/(?:message|inbox))?)(?:\?|$)/;
const isHub = (client: Client) => client?.client?.clientKind === HUB_CLIENT_KIND;
const hubMark = (client: Client) => isHub(client) ? { hubServerId: client?.hubServerId ?? null } : null;

export function readServerLabel() {
  try { return os.hostname().trim() || 'OpenChamber'; } catch { return 'OpenChamber'; }
}
const open = new Set<() => void>();
export function closeMachinesRuntimes() {
  for (const close of open) close();
  open.clear();
}
let active: Active | null = null;
let agentResults: WorkflowAgentResults | null = null;
let satelliteHooks: API.SatelliteHooks = { stateOf: () => null };
const turnListeners = new Set<Parameters<typeof API.subscribeMachineTurnEnds>[0]>();
const ownTurns = createTurnMessages();
const noMachines = () => new OpenChamberControlError('Other machines are not available on this server', 503);
export const hasMachinesForAgents: typeof API.hasMachinesForAgents = async () => active?.hasMachines() ?? false;
export const machineAwareHostLimit: typeof API.machineAwareHostLimit = limit => active?.hostPageLimit(limit) ?? limit;
export const mergeMachineSessions: typeof API.mergeMachineSessions = async (payload, limit, machine) => active ? active.mergeSessionList(payload, limit, machine) : payload;
export const openMachineFetch: typeof API.openMachineFetch = key => active?.remoteFetch(key) ?? null;
export const nameMachineProject: typeof API.nameMachineProject = (key, directory) =>
  active?.projectNameOf(key, directory) ?? machineProjectName([], async () => [], directory);
export const nameMachine: typeof API.nameMachine = async key => active?.machineNameOf(key) ?? '';
export const gateMachinePush: typeof API.gateMachinePush = async (session, key, stamp, kind, reply) =>
  active ? active.gatePush(session, key, stamp, kind, reply) : pushNow;
export const identifyHubCaller: typeof API.identifyHubCaller = async req => active?.hubCallerOf(req) ?? null;
export const identifyHubStanding: typeof API.identifyHubStanding = async req => active?.hubStandingOf(req) ?? 'revoked';
export const machineOutbox: typeof API.machineOutbox = () => active?.outbox ?? null;
export const setWorkflowAgentResultHandler: typeof API.setWorkflowAgentResultHandler = handler => { agentResults = handler; };
export const setSatelliteHooks: typeof API.setSatelliteHooks = hooks => { satelliteHooks = hooks; };
export const stampOwnTurn: typeof API.stampOwnTurn = payload => ownTurns.stamp(payload);
export const subscribeMachineTurnEnds: typeof API.subscribeMachineTurnEnds = listener => {
  turnListeners.add(listener);
  return () => { turnListeners.delete(listener); };
};
async function startHere() {
  if (!active) throw noMachines();
  return active.start();
}
async function trackHere() {
  if (!active) throw noMachines();
  return active.track();
}
const routeWork: MachineWork['route'] = async (action, input, directory, options, here) => {
  if (active) return active.route(action, input, directory, options, here);
  if (MACHINE_ACTIONS.has(action) || (targetKind.safeParse(input.target).data?.kind ?? 'local') !== 'local') throw noMachines();
  return here();
};
export const machineWork: typeof API.machineWork = { ownerOf: async (session: string) => active?.ownerOf(session), route: routeWork, reserveSlot: startHere, trackStart: trackHere };
async function defaultBranch(directory: string) {
  const { success, stdout } = await runGitCommand(directory, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  return success ? /^origin\/(.*)/.exec(stdout.trim())?.[1] ?? null : null;
}
const remotesOf = async (directory: string) => (await getRemotes(directory)).map(({ name, fetchUrl }) => ({ name, fetchUrl }));
function remember<Value>(ms: number, read: () => Promise<Value>) {
  let until = 0;
  let value: Promise<Value> | null = null;
  return (confirm = false) => {
    if (value && (Date.now() < until && !confirm || until === Infinity)) return value;
    until = Infinity;
    const current = read();
    value = current;
    current.then(() => { until = Date.now() + ms; }, () => { value = null; });
    return current;
  };
}

export const createMachinesRuntime: typeof API.createMachinesRuntime = ({
  dataDir, pendingWorkflowNodes, watchReports, onSessionReport, version, readSettings, readSessionStates, openCodeClient, getServerId, getRelayIdentity,
  authenticateClientToken, agentsOff, readSessionMetadata, updateSessionMetadata, globalEventHub, broadcastUiEvent, publishedStatus,
  seedPendingRequests = () => undefined, isSpaceSessionId = () => false, buildOpenCodeUrl, getOpenCodeAuthHeaders, isSessionArchived = () => false,
  updateSettings = async () => { throw new Error('This server cannot register projects'); },
  writeSlotSetting, desktopForward = null, subscribeSettingsChanges = () => () => undefined, saveMachineIcon, chatsRoots = () => [], extend,
}) => {
  const directory = path.join(dataDir, 'nodes');
  let hiddenSources: ReadonlySet<string> = new Set();
  let clientOfUrl: (req: IncomingMessage) => Client = () => null;
  let observePending: ((node: string) => void) | undefined;
  let closeSockets = () => {};
  let workflowAgents: ReturnType<typeof registerNodeWorkflowAgents> | undefined;
  const settings = async () => machineSettings.safeParse(await readSettings()).data ?? {};
  const savedProjects = async () => (await settings()).projects?.flatMap(entry => {
    if (!entry) return [];
    const { id, label, icon, color } = entry;
    return [{ ...(id && { id }), path: entry.path, label: label?.trim() || null, ...(icon && { icon }), ...(color && { color }) }];
  }) ?? [];
  const readProjectPaths = async () => (await savedProjects()).map(entry => ({ path: entry.path }));
  const warn = (what: string) => (error: Error) => console.warn(`[nodes] ${what}: ${error.message}`);

  const registry = createNodeRegistry({ directory, hiddenSources: () => hiddenSources });
  const host = createNodesHost({
    registry, controlDirectory: path.join(directory, 'ssh'), forward: desktopForward, isBlocked: areRemoteMachinesBlocked,
    installSpec: () => process.env.OPENCHAMBER_NODE_INSTALL_SPEC?.trim() || `@openchamber/web@${version}`,
    relayClient: Object.assign({ appVersion: version, platform: process.env.OPENCHAMBER_RUNTIME || 'web' }, { beforeDial: async (route: RelayRoute) => extension?.beforeRelayDial?.(route) }),
    async hubIdentity() {
      const serverId = await getServerId();
      if (!serverId) throw new Error('This server has no identity yet; try again in a moment');
      return { serverId, label: readServerLabel(), version };
    },
    satelliteView: (node, status) => satellites.views(node, status),
  });
  const readModels = remember(60000, async () => {
    const [{ models }, { hiddenModels = [] }] = await Promise.all([readOpenCodeCatalog(null), settings()]);
    const hidden = new Set(hiddenModels.map(entry => entry && `${entry.providerID}/${entry.modelID}`));
    return models.flatMap(entry => {
      const { data } = catalogModel.safeParse(entry);
      const name = data ? `${data.providerID}/${data.id}` : null;
      return name === null || hidden.has(name) ? [] : [name];
    });
  });
  const readIcon = () => settings().then(({ nodeIcon }) => nodeIcon, () => undefined);
  let icon = readIcon();
  const readResources = createResourceReader(async () => (await settings()).nodeProjectsRoot?.trim() || (await savedProjects())[0]?.path || '~/projects');
  const machine = {
    readIcon: () => icon, readServerId: getServerId, readName: readServerLabel, version, platform: process.platform,
    readSessionStates, readModels, readSatellite: () => satellites.status(), ...(agentsOff && { readAgentsOff: agentsOff.hubs }),
    readSessionParent: async (sessionID: string) => (await openCodeClient().session.get({ sessionID })).parentID ?? null,
  };
  function trackSlots() {
    const { read, readSlots, reserveSlot } = createNodeStatusReader({
      ...machine, reservations: createSlotReservations(), readSlotSetting: async () => (await settings()).nodeAgentSlots ?? null,
      machine: () => ({ cores: os.availableParallelism(), totalMemoryBytes: os.totalmem() }),
    });
    const load = async () => {
      const { busy, free, total } = await readSlots();
      return { running: busy, free, total };
    };
    return { read, load, start: reserveSlot };
  }
  function trackStarts() {
    const { read, readLoad, trackStart } = createNodeStatusReader({ ...machine, readResources });
    const load = async () => {
      const { running, load: total } = await readLoad();
      return { running, free: 1, total: total + 1 };
    };
    return { read, load, start: trackStart };
  }
  const status = writeSlotSetting ? trackSlots() : trackStarts();
  const publisher = createNodeStatusPublisher({
    readStatus: status.read,
    publish: ({ type, properties }) => broadcastUiEvent({ type, properties: JSON.parse(JSON.stringify(properties)) }, { remote: false }),
  });
  icon.then(async saved => { if (!saved && saveMachineIcon) await seedMachineIcon(saveMachineIcon); })
    .catch(() => console.warn('[nodes] Could not save the initial machine icon'));
  const readProjects = createNodeProjectsReader({
    readProjects: savedProjects, readRemotes: remotesOf, readDefaultBranch: defaultBranch,
    readPrefix: async folder => (await resolveWorktreeTopLevel(folder)).prefix,
    readWorktrees: async folder => (await getWorktrees(folder)).flatMap(tree => {
      const { branch, title, pinnedAt, pinList } = tree;
      return tree.path ? [{ path: tree.path, branch, ...(title && { title }), ...(pinnedAt !== undefined && { pinnedAt }), ...(pinList && { pinList }) }] : [];
    }),
  });
  const hubProjects = createHubProjects<NodeProject>({
    readPaths: async () => (await readProjectPaths()).map(entry => entry.path), readProjects,
    async onChange() { if (!areRemoteMachinesBlocked()) for (const { id } of await host.known()) events.reread(id); },
  });

  const delegations = createDelegations({ directory });
  const parentOn = (node: string) => (session: string) => delegations.find(node, session)?.parentSessionId ?? null;
  const projectSession = (node: string, record: JsonValue) => projectDelegatedParent(record, parentOn(node));
  async function hubHolds(sessionID: string, signal: AbortSignal) {
    try {
      await openCodeClient().session.get({ sessionID }, { signal });
      return true;
    } catch (error) { return isSessionNotFound(error) ? false : null; }
  }
  const isHubSession = async (session: string) => isSpaceSessionId(session) || await hubHolds(session, AbortSignal.timeout(metadataTime)) === true;
  const sessions = createNodeSessions({
    host, hubName: () => readServerLabel().replace(/\.local$/i, ''), readHubProjects: hubProjects.read, hubHolds, claimsStore: createClaimsStore({ directory }),
    project: projectSession, onListChange: node => events.reread(node),
  });
  const { index, holderOf, confirmHolder, findHolder } = sessions;
  const dispatcher = createNodeDispatcher({
    project: projectSession, sessions: { index, holderOf, confirmHolder, findHolder, isConflicting: session => holderOf(session) !== null && isSpaceSessionId(session) },
    nodes: {
      isKnown: host.isKnown, reachOf: host.reachOf, ...(!writeSlotSetting && { checkReach: host.checkReach }), tokenOf: host.tokenOf, want: host.want,
      capabilitiesOf: async id => host.liveOf(id).status?.capabilities ?? (await host.known()).find(node => node.id === id)?.last?.capabilities ?? [],
      requester: {
        hostFor: host.hostOf, close: () => undefined,
        request: (node, request) => host.request(node, request.method === 'GET' && slowReads.test(request.path) ? { ...request, timeoutMs: NODE_SESSION_READ_TIMEOUT_MS } : request),
      },
    },
  });
  const drain = (node: string) => { void outboxReader.drain(node); };
  const delegation = createDelegation({ host, delegations, holderOf, isHubSession, drain, readIdentity: async folder => repositoryIdentityOfRemotes(await getRemotes(folder)) });
  const outboxReader = createOutboxReader({
    pendingWorkflowNodes, host, delegations, callJson: delegation.callJson,
    deliver: createResultDelivery({ delegations, buildOpenCodeUrl, getOpenCodeAuthHeaders, isSessionArchived, watchReports, onSessionReport, workflowAgents: () => agentResults }),
  });
  async function clientOf(req: IncomingMessage) {
    const token = getBearerTokenFromRequest(req);
    return token ? authenticateClientToken(token, req) : null;
  }
  async function hubCallerOf(req: IncomingMessage): Promise<HubCaller | null> {
    const client = await clientOf(req);
    if (!isHub(client) || !client?.hubServerId) return null;
    return { hub: client.hubServerId, hubLabel: client.client?.deviceName || client.client?.label || 'another OpenChamber' };
  }
  const prepareMachineFileSeal = createMachineFileSealing({ registry, request: host.request });
  const satellites = createSatelliteRuntime({
    dataDir, readSettings, updateSettings, readOwnProjects: readProjects, known: registry.list, update: registry.update, liveOf: host.liveOf, prepareMachineFileSeal,
    getRelayIdentity, request: host.request, want: host.want, hubOf: hubCallerOf, onChange: publisher.notify,
  });
  setSatelliteHooks(satellites.hooks);
  const events = createNodeEventSources({
    host: {
      ...host,
      acceptStatus(node, value) {
        const accepted = host.acceptStatus(node, value);
        if (accepted) satellites.observe(node);
        return accepted;
      },
      setControlConnected(node, connected) {
        host.setControlConnected(node, connected);
        if (connected) satellites.observe(node, true);
      },
    },
    sessions, hub: globalEventHub, publishedStatus, onOutbox: drain, project: (node, payload) => projectDelegatedEvent(payload, parentOn(node)),
    broadcastUiEvent: event => broadcastUiEvent(event, { remote: true }),
    seedPending(node, pending, startedAt) {
      const changed = seedPendingRequests(node, pending, startedAt);
      observePending?.(node);
      return changed;
    },
    async onTurnEnd(nodeId, { hub, ...turn }) { if (hub === await getServerId()) for (const listener of turnListeners) listener({ nodeId, ...turn }); },
  });

  const outbox = createDispatchOutboxStore({ dataDir, onWrite: hub => broadcastUiEvent({ type: DISPATCH_OUTBOX_HINT, properties: { hub } }, { remote: false }) });
  async function start() {
    const { bind, release } = await status.start();
    publisher.notify();
    return { bind, release() { release(); publisher.notify(); } };
  }
  // Control drops the code of an error that is not its own, and a hub needs no_free_slot to try another machine.
  const track = writeSlotSetting ? () => start().catch((error: Error) => {
    const fields = controlErrorFields(error);
    throw new OpenChamberControlError(error.message, Number(fields?.statusCode) || 503, { code: fields?.code ?? 'no_free_slot' });
  }) : start;
  const autoSources = {
    satelliteStateOf: (node: string, identity: string) => satelliteHooks.stateOf(node, identity),
    async askStatus(node: string, timeoutMs: number) {
      const { reach, projects } = host.liveOf(node);
      if (reach !== 'online' || !projects) return host.demandStatus(node, timeoutMs);
      const answer = await delegation.callJson(node, { method: 'GET', path: statusPath, timeoutMs });
      return host.acceptStatus(node, answer) ? host.liveOf(node).status : null;
    },
    async local(confirm = false) {
      const [{ autoIncludesLocal }, load, resources, models] = await Promise.all([
        settings(), status.load(), readResources(confirm), readModels(confirm).catch(() => null),
      ]);
      return { included: autoIncludesLocal !== false, ...load, resources, models };
    },
  };
  const agentSources = { ...autoSources, agentsOf: getServerId };
  const { route, ownerOf, loadTeam } = createMachineWork({
    host, delegation, delegations, isHubSession, localName: readServerLabel,
    ...(writeSlotSetting ? { autoSources: agentSources, reserveLocalSlot: start } : { agentsOf: getServerId, version }),
    blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR,
    holderOf: async session => await findHolder(session) === null || isSpaceSessionId(session) ? null : confirmHolder(session),
    reread(node) {
      sessions.invalidate(node);
      events.reread(node);
    },
  });
  attachMachineAgentPort(writeSlotSetting ? createMachineAgentPort({ host, delegation, autoSources: agentSources, localName: readServerLabel, drain })
    : createMachineAgentPort({ host, delegation, askStatus: autoSources.askStatus, drain }));

  async function askMetadata(node: string, session: string, change?: MetadataChange) {
    const target = `/api/openchamber/sessions/${encodeURIComponent(session)}/metadata`;
    const headers = { accept: 'application/json', ...(change && { 'content-type': 'application/json' }) };
    const { status: code, body } = await host.request(node, {
      method: change ? 'POST' : 'GET', path: change ? `${target}/compare-and-set` : target, headers,
      body: change ? Buffer.from(JSON.stringify({ expected: change[0], patch: change[1] })) : null, timeoutMs: metadataTime,
    });
    if (code !== 200) {
      body.resume();
      throw new Error(`status ${code}`);
    }
    const payload: JsonValue = JSON.parse(await readCappedText(body, 1024 * 1024));
    return isJsonObject(payload) ? { metadata: payload.metadata ?? null, conflict: payload.conflict === true } : { metadata: null, conflict: false };
  }
  const gatePush = createTurnPushGate({
    ownServerId: getServerId, whenAdmitted: ownTurns.whenAdmitted, wait: ms => new Promise(done => { setTimeout(done, ms).unref(); }),
    readLocalVia: async (session, message) => viaOf(await readSessionMetadata(session), message),
    readNodeVia: async (node, session, message) => viaOf((await askMetadata(node, session)).metadata, message),
    async markLocal(session, message, turn) { await updateSessionMetadata(session, deliverOnce(message, 'machine', turn)); },
    markNode: async (node, session, messageId, turnId) => deliverOnRemote({
      messageId, turnId, hub: await getServerId() ?? '', read: async () => (await askMetadata(node, session)).metadata,
      compareAndSet: async (...change) => ({ conflict: (await askMetadata(node, session, change)).conflict }),
    }),
    announce: ({ sessionId, messageId, turnId, kind, hub, replyId, announcedAt }) => broadcastUiEvent({
      type: TURN_END_EVENT, properties: { sessionID: sessionId, messageID: messageId, turnID: turnId, kind, hub, replyID: replyId, announcedAt },
    }, { remote: false }),
  });
  const recordVia = createViaRecorder({
    watchEnqueued: ownTurns.watchEnqueued, admit: ownTurns.admit,
    async writeVia(session, { messageId, hub }) { await updateSessionMetadata(session, current => admissionPatch(current, messageId, hub, Date.now())); },
  });
  const noTransit = createNoTransitGuard({
    hubOfToken: async (token, req) => hubMark(await authenticateClientToken(token, req)), hubOfUrlToken: req => hubMark(clientOfUrl(req)), marksHub: marksHubRoute,
  });
  setHubIdentifier(noTransit.identify);
  const extension = extend?.({
    dataDir, requestNode: host.request, isKnownNode: host.isKnown, knownNodes: host.known, liveOfNode: host.liveOf, demandNodeStatus: host.demandStatus,
    rereadNodeProjects: host.rereadProjects, prepareMachineFileSeal, getRelayIdentity, readSessionStates, getServerId, readServerLabel, readProjectPaths,
    openMachineFilePayload: async (sealed, purpose) => openMachineFilePayload(await getRelayIdentity(), sealed, purpose), addNode: host.add,
  });
  hiddenSources = new Set(extension?.hiddenSources);

  const previews = createPreviewListeners({
    want: host.want,
    async openSocket(node, target) {
      if (areRemoteMachinesBlocked()) throw new NodeError('enterprise_mode', REMOTE_MACHINES_BLOCKED_ERROR);
      return host.openSocket(node, target);
    },
  });
  const domainPreviews = createDomainPreviews(previews, async () => previewDomain.safeParse(await readSettings()).data?.machinePreviewDomain);
  const chooseDraft = createDraftChooser({
    ...autoSources, host, nodes: registry.list, identity: delegation.callerIdentity, localName: readServerLabel, localProjects: hubProjects.read,
    exists: folder => stat(folder).then(info => info.isDirectory(), () => false),
  });
  async function chooseAuto(folder: string, wanted: string | null, selected?: Parameters<typeof chooseDraft>[2]) {
    if (selected || !writeSlotSetting) return chooseDraft(folder, wanted, selected);
    const identity = await delegation.callerIdentity(folder);
    const { candidates: [first], passed } = await autoCandidates({ ...autoSources, nodes: host.known, liveOf: host.liveOf }, { identity, model: wanted, localName: readServerLabel(), caller: 'person' });
    if (!first) return { target: null, passed };
    if (first.kind === 'local') return { target: { kind: 'local' as const }, directory: folder, passed };
    const { id, name } = first.node;
    const match = host.liveOf(id).projects?.find(entry => entry.identity === identity);
    return { target: { kind: 'node' as const, nodeId: id, name }, directory: match ? nodeKeyOf(id, match.directory) : null, passed };
  }
  const leave = [
    subscribeSettingsChanges(({ changedKeys }) => {
      if (changedKeys.includes('nodeIcon')) {
        icon = readIcon();
        publisher.notify();
      }
      if (changedKeys.includes('projects')) hubProjects.projectsSaved().catch(warn("the hub's projects could not be read"));
    }),
    host.onChange(node => {
      if (host.reachOf(node) === 'online') satellites.observe(node, true);
      else satellites.forget(node);
    }),
    globalEventHub.subscribeStatus(({ type }) => { if (type === 'connect') sessions.forgetInconclusiveOwners(); }),
    globalEventHub.subscribeEvent(event => { for (const { type } of event.translated()) if (type === 'session.status') publisher.notify(); }),
    agentsOff?.subscribe(publisher.notify),
  ];
  function close() {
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
    dispatcher.close();
    for (const stop of leave) stop?.();
    host.close();
    satellites.close();
    setSatelliteHooks({ stateOf: () => null });
    trackFinalWrite(sessions.flushClaims());
    active = null;
  }
  const nodeFetch = createSpaceFetch({
    async requestInside(node, request) {
      const { body, status: statusCode } = await host.request(node, request);
      return Object.assign(body, { statusCode });
    },
  });
  active = {
    hostPageLimit: sessions.hostPageLimit, mergeSessionList: sessions.mergeSessionList, gatePush, start, track, ownerOf, hubCallerOf, outbox,
    route: (action, input, folder, { bindWake, contextSessionId = null }, here) =>
      route(action, input, { bindWake, contextSessionId, contextDirectory: folderText.safeParse(folder).data ?? null }, here),
    hubStandingOf: async req => hubStandingOf(await clientOf(req)), hasMachines: async () => !areRemoteMachinesBlocked() && (await host.known()).some(node => node.agents),
    remoteFetch(key) {
      const node = nodeIdOfUpstreamKey(key);
      return node ? nodeFetch(node) : null;
    },
    async projectNameOf(key, folder) {
      const node = nodeIdOfUpstreamKey(key);
      return machineProjectName(node ? host.liveOf(node).projects ?? [] : [], hubProjects.read, folder);
    },
    async machineNameOf(key) {
      const node = nodeIdOfUpstreamKey(key);
      return node ? host.nameOf(node) : '';
    },
  };
  open.add(close);

  return {
    close, teamDelegations: delegations.team, loadTeam,
    observePending(listener) { observePending = listener; },
    teamParent(node, session) {
      const entry = delegations.find(node, session);
      return entry && entry.owned !== false && entry.recipient.kind === 'session' ? entry.parentSessionId : null;
    },
    registerRoutes(app, express, tunnelScope, workflow) {
      const agentsOffFor = async (req: Request) => (await clientOf(req))?.client?.agentsOff;
      const put = (node: string, target: string, body: { total: number } | { icon: MachineIcon }) => delegation.callJson(node, { method: 'PUT', path: `/api/openchamber/node/${target}`, body, timeoutMs: metadataTime });
      registerHubAgentGate(app, agentsOffFor, express);
      workflowAgents = registerNodeWorkflowAgents(app, { ...workflow, dataDir, hubOf: hubCallerOf, agentsOff: agentsOffFor, outbox: () => outbox,
        ...(writeSlotSetting ? { reserveSlot: start } : { trackStart: start }) });
      registerNodeSelfRoutes(app, {
        chatsRoots, readStatus: status.read, readProjects, hubOf: hubCallerOf, agentsOff: agentsOffFor, outbox, ...(writeSlotSetting && { writeSlotSetting }),
        readSidebar: async () => nodeSidebarOf(await readSettings({ surface: process.env.OPENCHAMBER_RUNTIME === 'desktop' ? 'desktop' : 'web' })),
        isActiveClientToken: async (token, req) => Boolean(await authenticateClientToken(token, req)),
        async writeIcon(nodeIcon) { await saveMachineIcon(() => ({ nodeIcon })); },
      });
      registerNodesRoutes(app, {
        express, getHost: () => areRemoteMachinesBlocked() ? null : host, blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR, previews, domainPreviews, chooseAuto,
        localName: readServerLabel, renewAccountNode: extension?.renewAccountNode,
        isHubCaller: async req => isHub(clientOfUrl(req)) || Boolean(await noTransit.identify(req)),
        ...(writeSlotSetting && { setSlots: async (node: string, total: number) => { await put(node, 'slots', { total }); } }),
        localActivity: async () => activityOf({ ...await status.load(), resources: await readResources() }),
        async setIcon(node, chosen) {
          z.object({ icon: z.literal(chosen) }).parse(await put(node, 'icon', { icon: chosen }));
          host.acceptIcon(node, chosen);
        },
        isHubComputer: req => isOnHubComputer(req, {
          isLocalScope: () => tunnelScope.classifyRequestScope(req) === 'local', isHubCaller: async () => isHub(clientOfUrl(req)) || await noTransit.identify(req),
        }),
      });
      satellites.registerRoutes(app, express);
      extension?.registerRoutes(app, express);
    },
    routeRemotes(spaces) {
      const remotes = skipRemotesForHub((req, res, local) => spaces(req, res, () => {
        if (!areRemoteMachinesBlocked()) return dispatcher.middleware(req, res, local);
        if (dispatcher.routeOf(req) === null) return local();
        res.status(403).json({ error: REMOTE_MACHINES_BLOCKED_ERROR, code: 'enterprise_mode' });
      }));
      const forward: RequestHandler = (req, res, next) => remotes(req, res, () => recordVia(req, res, next));
      return (req, res, next) => noTransit.middleware(req, res, () => extension ? extension.guard(req, res, () => forward(req, res, next)) : forward(req, res, next));
    },
    routeUpgrades({ uiAuthController, tunnelAuthController, isRequestOriginAllowed }, listener) {
      clientOfUrl = req => uiAuthController?.urlAuthClientOf(req) ?? null;
      const sockets = createNodeSockets({
        isBlocked: areRemoteMachinesBlocked, blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR, isKnown: host.isKnown, reachOf: host.reachOf, want: host.open,
        isOnRelay: node => host.liveOf(node).route === 'relay', openSocket: host.openSocket,
        authorize: composeSocketAdmission(createTerminalAdmission({ uiAuthController, tunnelAuthController, isRequestOriginAllowed }),
          createUpgradeAuthorizer({ uiAuthController, isRequestOriginAllowed })),
      });
      closeSockets = sockets.close;
      return noTransit.guardUpgrade((req, socket, head) => { if (!sockets.upgradeHandler(req, socket, head)) listener(req, socket, head); });
    },
    skipsBodyParsing: req => !areRemoteMachinesBlocked() && dispatcher.skipsBodyParsing(req),
    async start() {
      await satellites.start();
      await host.start();
      await events.follow();
      await outboxReader.sweep().catch(warn('the delegation registry could not be read'));
    },
  };
};
