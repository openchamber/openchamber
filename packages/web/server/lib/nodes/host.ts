import { z } from 'zod';

import { createNodeEnrollment, revokeOnNode } from './enroll.js';
import type { EnrollRequest, HubIdentity } from './enroll.js';
import { NodeError, failureCode, failureMessage, isRouteRefusal } from './errors.js';
import { isHubLinked } from './registry.js';
import { absorbWindows } from './windows.js';
import type { NodeRecord, NodeRegistry, NodeRoute } from './registry.js';
import { chooseRoute } from './route-choice.js';
import { INSECURE_FILE_ROUTE, routeCarriesSecrets } from './route-privacy.js';
import { bindingsOf, satelliteStatusSchema, satelliteViewsOf } from './satellites.js';
import type { SatelliteView } from './satellites.js';
import { createRelayTunnels } from './routes/relay.js';
import type { RelayTunnels } from './routes/relay.js';
import { nodeRequestSignal, openRouteConnection, parseJsonAnswer, sendToNode } from './transport.js';
import type { SocketTarget } from './upstream-socket.js';
import type { DesktopForward, RouteConnection, RouteContext, StreamRequest } from './transport.js';

const PROBE_TIMEOUT_MS = 5_000;
const RELAY_PROBE_TIMEOUT_MS = 15_000;
const RELAY_RECHECK_MS = 5 * 60_000;
const PROJECTS_TIMEOUT_MS = 15_000;
const ONLINE_INTERVAL_MS = 10_000;
const HEALTH_INTERVAL_MS = 60_000;
const WANT_HOLD_MS = 5 * 60_000;
const KNOWN_TTL_MS = 2_000;
const RETRY_BASE_MS = 15_000;
const RETRY_CAP_MS = 5 * 60_000;
const PROJECTS_MAX_AGE_MS = 60_000;

export type NodeReach = 'checking' | 'online' | 'unreachable' | 'needs_update' | 'refused';

const healthSchema = z.object({ serverId: z.string().optional() }).passthrough();
const slotsSchema = z.object({ total: z.number(), busy: z.number(), free: z.number() });
const statusSchema = z.object({
  v: z.literal(1),
  serverId: z.string(),
  name: z.string(),
  version: z.string(),
  platform: z.string(),
  capabilities: z.array(z.string()),
  slots: slotsSchema,
  models: z.array(z.string()).optional().catch(undefined),
  satellite: z.array(satelliteStatusSchema).optional().catch(undefined),
});
const projectSchema = z.object({
  directory: z.string(),
  name: z.string(),
  identity: z.string().nullable(),
  defaultBranch: z.string().nullable(),
  worktrees: z.array(z.object({ directory: z.string(), branch: z.string().nullable() })),
});
const projectsSchema = z.object({ projects: z.array(projectSchema) });

export type NodeLiveStatus = z.infer<typeof statusSchema>;
export type NodeProjectEntry = z.infer<typeof projectSchema>;

interface NodeState {
  reach: NodeReach;
  route: NodeRoute['kind'] | null;
  routeKey: string | null;
  status: NodeLiveStatus | null;
  projects: NodeProjectEntry[] | null;
  projectsReadAt: number;
  error: string | null;
  errorCode: string | null;
  failures: number;
  checkedAt: number | null;
  timer: ReturnType<typeof setTimeout> | null;
  probing: { complete: Promise<void>; route: Promise<void> } | null;
  connections: Map<string, RouteConnection>;
  controlConnected: boolean;
  wantedAt: number;
}

interface KnownNodes {
  nodes: NodeRecord[];
  readAt: number;
}

export interface NodeView {
  id: string;
  linked: boolean;
  removal: 'pending' | null;
  name: string;
  serverId: string;
  source: string;
  routes: { kind: NodeRoute['kind']; label: string; url: string | null }[];
  auto: boolean;
  addedAt: string;
  lastSeenAt: string | null;
  last: NodeRecord['last'];
  reach: NodeReach;
  route: NodeRoute['kind'] | null;
  error: string | null;
  errorCode: string | null;
  slots: NodeLiveStatus['slots'] | null;
  models: string[] | null;
  projects: NodeProjectEntry[] | null;
  satellite: SatelliteView[];
  checkedAt: string | null;
}

const routeLabel = (route: NodeRoute) => {
  switch (route.kind) {
    case 'direct': return new URL(route.url).host;
    case 'ssh': return `${route.destination} → 127.0.0.1:${route.port}`;
    case 'forward': return 'SSH';
    case 'relay': return `relay ${new URL(route.relayUrl).host}`;
  }
};

const isRelay = (route: NodeRoute) => route.kind === 'relay';
export const publicKind = (kind: NodeRoute['kind']) => (kind === 'forward' ? 'ssh' : kind);
const nodeTimedOut = () => new NodeError('node_unreachable', 'The machine did not answer in time');

const withinDeadline = async <Result,>(signal: AbortSignal, work: () => Promise<Result>) => {
  if (signal.aborted) throw nodeTimedOut();
  let abort = () => {};
  const expiry = new Promise<never>((_, reject) => {
    abort = () => reject(nodeTimedOut());
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([work(), expiry]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
};

export function createNodesHost({ registry, hubIdentity, controlDirectory, installSpec, relayClient, relay: givenRelay, forward = null, headstart, now = Date.now, logger = console, isBlocked, satelliteView = (node, status) => satelliteViewsOf(bindingsOf(node), status) }: {
  installSpec: () => string;
  forward?: DesktopForward | null;
  registry: NodeRegistry;
  hubIdentity: () => Promise<HubIdentity>;
  controlDirectory: string | null;
  relayClient: { appVersion: string; platform: string };
  relay?: RelayTunnels;
  headstart?: (() => Promise<void>) | undefined;
  now?: () => number;
  logger?: Pick<Console, 'warn'>;
  isBlocked: () => boolean;
  satelliteView?: (node: NodeRecord, status: NodeLiveStatus['satellite'] | null | undefined) => SatelliteView[];
}) {
  const states = new Map<string, NodeState>();
  const listeners = new Set<(nodeId: string) => void>();
  let known: KnownNodes = { nodes: [], readAt: -Infinity };
  let knownRead: Promise<NodeRecord[]> | null = null;
  const changed = (nodeId: string) => {
    for (const listener of listeners) listener(nodeId);
  };
  const readKnown = async () => {
    if (now() - known.readAt < KNOWN_TTL_MS) return known.nodes;
    knownRead ??= registry.list().then((nodes) => {
      known = { nodes, readAt: now() };
      return nodes;
    }).finally(() => { knownRead = null; });
    return knownRead;
  };
  const relay = givenRelay ?? createRelayTunnels(relayClient);
  const context: RouteContext = { controlDirectory, relay, forward };
  const linkFailures = new Map<string, NodeError>();
  const enrollment = createNodeEnrollment({ hubIdentity, context, installSpec });
  let closed = false;
  let changes: Promise<unknown> = Promise.resolve();

  const oneChangeAtATime = <Result,>(work: () => Promise<Result>) => {
    const run = changes.then(work, work);
    changes = run.catch(() => undefined);
    return run;
  };

  const stateOf = (nodeId: string) => {
    let state = states.get(nodeId);
    if (!state) {
      state = { reach: 'checking', route: null, routeKey: null, status: null, projects: null, projectsReadAt: 0, error: null, errorCode: null, failures: 0, checkedAt: null, timer: null, probing: null, connections: new Map(), controlConnected: false, wantedAt: -Infinity };
      states.set(nodeId, state);
    }
    return state;
  };

  const connectionFor = (state: NodeState, route: NodeRoute) => {
    const key = JSON.stringify(route);
    const existing = state.connections.get(key);
    if (existing) return existing;
    const value = openRouteConnection(route, context);
    state.connections.set(key, value);
    return value;
  };

  const dropStaleConnections = (state: NodeState, routes: NodeRoute[]) => {
    const current = new Set(routes.map((route) => JSON.stringify(route)));
    for (const [key, connection] of state.connections) {
      if (current.has(key)) continue;
      connection.close();
      state.connections.delete(key);
    }
  };

  const forget = (nodeId: string, routes: NodeRoute[] = []) => {
    const state = states.get(nodeId);
    for (const route of routes) if (route.kind === 'relay') relay.retire(route);
    if (!state) return;
    if (state.timer) clearTimeout(state.timer);
    for (const connection of state.connections.values()) connection.close();
    states.delete(nodeId);
    known = { nodes: known.nodes, readAt: -Infinity };
    changed(nodeId);
  };

  const schedule = (nodeId: string, delayMs: number) => {
    const state = states.get(nodeId);
    if (!state || closed) return;
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.timer = null;
      void probe(nodeId, false);
    }, delayMs);
    state.timer.unref?.();
  };

  const probeRoute = async (node: NodeRecord, state: NodeState, route: NodeRoute, token: string | null) => {
    const connection = connectionFor(state, route);
    const timeoutMs = isRelay(route) ? RELAY_PROBE_TIMEOUT_MS : PROBE_TIMEOUT_MS;
    const health = await sendToNode(connection, { path: '/health', timeoutMs });
    const parsed = health.status === 200 ? parseJsonAnswer(health, healthSchema) : null;
    if (!parsed) throw new NodeError('node_unreachable', 'No OpenChamber answered on this route');
    if (parsed.serverId !== node.serverId) throw new NodeError('server_mismatch', 'A different OpenChamber answers on this route now');
    if (!token) throw new NodeError('node_refused', 'The hub holds no token for this machine');
    const answer = await sendToNode(connection, { path: '/api/openchamber/node/status', headers: { authorization: `Bearer ${token}` }, timeoutMs });
    if (answer.status === 404) return { connection, status: null, reach: 'needs_update' as const };
    if (answer.status === 401 || answer.status === 403) throw new NodeError('node_refused', 'The machine no longer accepts the hub\'s token; add it again');
    const status = answer.status === 200 ? parseJsonAnswer(answer, statusSchema) : null;
    if (!status) throw new NodeError('node_unreachable', `The machine answered its status with ${answer.status}`);
    return { connection, status, reach: 'online' as const };
  };

  const readProjects = async (connection: RouteConnection, token: string) => {
    const answer = await sendToNode(connection, { path: '/api/openchamber/node/projects', headers: { authorization: `Bearer ${token}` }, timeoutMs: PROJECTS_TIMEOUT_MS });
    return answer.status === 200 ? parseJsonAnswer(answer, projectsSchema)?.projects ?? null : null;
  };

  const isLive = (nodeId: string, state: NodeState) => !closed && states.get(nodeId) === state;

  const probeOnce = async (nodeId: string, demand: boolean, routeFound: () => void) => {
    const node = (await registry.list()).find((entry) => entry.id === nodeId);
    if (!node || closed) {
      forget(nodeId);
      return;
    }
    const state = stateOf(nodeId);
    if (isBlocked()) {
      schedule(nodeId, RETRY_CAP_MS);
      return;
    }
    dropStaleConnections(state, node.routes);
    const hasNonRelay = node.routes.some((route) => !isRelay(route));
    const wasOnRelay = state.route === 'relay';
    const includeRelay = demand || (state.route !== null && !wasOnRelay);
    if (!includeRelay && !hasNonRelay) return;
    const token = await registry.tokenOf(nodeId);
    const choice = await chooseRoute({
      routes: node.routes,
      includeRelay,
      probe: (route) => (isLive(nodeId, state) ? probeRoute(node, state, route, token) : Promise.reject(new NodeError('node_removed', 'The machine was removed'))),
      headstart,
    });
    if (!isLive(nodeId, state)) return;
    const { winner } = choice;
    const before = `${state.reach}:${state.route}`;
    if (winner) {
      const { result } = winner;
      state.reach = result.reach;
      state.route = winner.route.kind;
      state.routeKey = JSON.stringify(winner.route);
      state.status = result.status;
      state.error = null;
      state.errorCode = null;
      state.failures = 0;
      state.checkedAt = now();
      routeFound();
      if (result.status && token && now() - state.projectsReadAt >= PROJECTS_MAX_AGE_MS) {
        state.projects = (await readProjects(result.connection, token).catch(() => null)) ?? state.projects;
        state.projectsReadAt = now();
      }
      const last = result.status ? { version: result.status.version, platform: result.status.platform, capabilities: result.status.capabilities } : node.last;
      await registry.update(nodeId, (entry) => ({ ...entry, lastSeenAt: new Date(now()).toISOString(), last }));
      if (!isRelay(winner.route)) schedule(nodeId, state.controlConnected ? HEALTH_INTERVAL_MS : ONLINE_INTERVAL_MS);
      else if (hasNonRelay) schedule(nodeId, RELAY_RECHECK_MS);
      if (`${state.reach}:${state.route}` !== before) changed(nodeId);
      return;
    }
    if (wasOnRelay && !includeRelay) {
      schedule(nodeId, RELAY_RECHECK_MS);
      return;
    }
    const refusal = choice.failures.find(({ error }) => isRouteRefusal(failureCode(error)));
    const last = refusal ?? choice.failures.at(-1) ?? null;
    state.reach = refusal ? 'refused' : 'unreachable';
    state.route = null;
    state.routeKey = null;
    state.status = null;
    state.error = last ? last.error.message : null;
    state.errorCode = last ? failureCode(last.error) : null;
    state.failures += 1;
    state.checkedAt = now();
    if (hasNonRelay) schedule(nodeId, Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** (state.failures - 1)));
    if (`${state.reach}:${state.route}` !== before) changed(nodeId);
  };

  const probe = (nodeId: string, demand: boolean, routeOnly = false) => {
    const state = stateOf(nodeId);
    if (!state.probing) {
      let routeFound = () => {};
      const route = new Promise<void>((resolve) => { routeFound = resolve; });
      const complete = probeOnce(nodeId, demand, routeFound).catch((error) => {
        logger.warn?.(`[nodes] probing machine ${nodeId} failed: ${failureCode(error) ?? 'error'}`);
      }).finally(() => { state.probing = null; routeFound(); });
      state.probing = { complete, route };
    }
    return routeOnly ? state.probing.route : state.probing.complete;
  };

  const view = (node: NodeRecord): NodeView => {
    const state = states.get(node.id);
    const linkFailure = state?.reach === 'refused' ? linkFailures.get(node.id) : undefined;
    const accessRevoked = linkFailure?.code === 'account_access_revoked' ? linkFailure : undefined;
    return {
      id: node.id,
      linked: true,
      removal: node.removal ?? null,
      name: node.name,
      serverId: node.serverId,
      source: node.source,
      routes: node.routes.map((route) => ({ kind: publicKind(route.kind), label: routeLabel(route), url: route.kind === 'direct' ? route.url : null })),
      auto: node.auto,
      addedAt: node.addedAt,
      lastSeenAt: node.lastSeenAt,
      last: node.last,
      reach: state?.reach ?? 'checking',
      route: state?.route ? publicKind(state.route) : null,
      error: accessRevoked?.message ?? state?.error ?? null,
      errorCode: accessRevoked?.code ?? state?.errorCode ?? null,
      slots: state?.status?.slots ?? null,
      models: state?.status?.models ?? null,
      projects: state?.projects ?? null,
      satellite: satelliteView(node, state?.status?.satellite),
      checkedAt: state?.checkedAt ? new Date(state.checkedAt).toISOString() : null,
    };
  };

  const pendingView = (node: NodeRecord): NodeView => {
    const failure = linkFailures.get(node.id);
    return {
      ...view({ ...node, routes: [] }),
      linked: false,
      reach: node.hubLink === 'needs_update' ? 'needs_update' : failure ? 'unreachable' : 'checking',
      error: failure?.message ?? null,
      errorCode: failure?.code ?? null,
    };
  };

  const needsLink = (node: NodeRecord) => Boolean(node.windows?.length) && (!isHubLinked(node) || states.get(node.id)?.reach === 'refused');

  const joinTarget = (machines: NodeRecord[], node: NodeRecord, serverId: string) => machines.find((entry) => entry.id !== node.id && entry.serverId === serverId && isHubLinked(entry) && states.get(entry.id)?.reach !== 'refused');

  const linkOne = async (node: NodeRecord, waitForRelink: boolean) => {
    if (!needsLink(node)) return null;
    try {
      const secrets = await registry.windowSecretsOf(node.id);
      const machines = await registry.machines();
      const result = await enrollment.link({ name: node.name, serverId: node.serverId, windows: (node.windows ?? []).map((window) => ({ window, secrets: secrets[window.hostId] })) }, (serverId) => joinTarget(machines, node, serverId) !== undefined);
      if ('joins' in result) {
        const target = joinTarget(machines, node, result.joins);
        if (!target) return null;
        await registry.mutate((state) => {
          absorbWindows(state, node.id, target.id);
          return { state, result: undefined };
        });
        linkFailures.delete(node.id);
        known = { nodes: known.nodes, readAt: -Infinity };
        changed(target.id);
        return target;
      }
      const { node: linked } = await registry.add(result, { recordId: node.id });
      linkFailures.delete(node.id);
      known = { nodes: known.nodes, readAt: -Infinity };
      changed(linked.id);
      if (waitForRelink && isHubLinked(node)) {
        await states.get(linked.id)?.probing?.complete;
        await probe(linked.id, true);
      } else {
        void probe(linked.id, true);
      }
      return linked;
    } catch (error) {
      const failure = error instanceof NodeError ? error : new NodeError('node_unreachable', failureMessage(error));
      linkFailures.set(node.id, failure);
      if ((failure.code === 'needs_update') !== (node.hubLink === 'needs_update')) {
        await registry.update(node.id, (entry) => {
          const next = { ...entry };
          delete next.hubLink;
          return failure.code === 'needs_update' ? { ...next, hubLink: 'needs_update' } : next;
        });
      }
      changed(node.id);
      return null;
    }
  };

  const link = (nodeId: string | null = null) => oneChangeAtATime(async () => {
    if (isBlocked()) throw new NodeError('refused_by_policy', 'The administrator turned off other machines');
    const pending = (await registry.machines()).filter((node) => (nodeId === null || node.id === nodeId) && needsLink(node));
    for (const node of pending) await linkOne(node, nodeId !== null);
    for (const node of await registry.list()) if (states.get(node.id)?.errorCode === 'ssh_not_connected') void probe(node.id, true);
    const hostId = pending[0]?.windows?.[0]?.hostId;
    const found = nodeId === null ? undefined : (await registry.machines()).find((node) => node.id === nodeId || (hostId !== undefined && node.windows?.some((window) => window.hostId === hostId)));
    return found ? (isHubLinked(found) ? view(found) : pendingView(found)) : null;
  });

  const start = async () => {
    for (const node of await registry.list()) void probe(node.id, false);
    if (!isBlocked()) void link().catch((error) => logger.warn?.(`[nodes] linking saved machines failed: ${failureCode(error) ?? 'error'}`));
  };

  const needsDemandProbe = (node: NodeRecord) => {
    if (!node.routes.some(isRelay)) return false;
    const state = states.get(node.id);
    if (!state) return true;
    if (state.probing || (state.route !== null && state.route !== 'relay')) return false;
    return state.checkedAt === null || now() - state.checkedAt >= ONLINE_INTERVAL_MS;
  };

  const list = async () => {
    const machines = await registry.machines();
    const nodes = machines.filter(isHubLinked);
    if (!isBlocked()) for (const node of nodes) if (needsDemandProbe(node)) void probe(node.id, true);
    return machines.map((node) => (isHubLinked(node) ? view(node) : pendingView(node)));
  };

  const add = (request: EnrollRequest) => oneChangeAtATime(async () => {
    if (isBlocked()) throw new NodeError('refused_by_policy', 'The administrator turned off other machines');
    const enrolled = await enrollment.enroll(request);
    const { node, updated } = await registry.add(enrolled);
    linkFailures.delete(node.id);
    known = { nodes: known.nodes, readAt: -Infinity };
    const state = stateOf(node.id);
    state.projectsReadAt = 0;
    state.failures = 0;
    await state.probing;
    await probe(node.id, true);
    return { node: view(node), updated };
  });

  const retry = async (nodeId: string) => {
    const node = (await registry.list()).find((entry) => entry.id === nodeId);
    if (!node) return null;
    stateOf(nodeId).projectsReadAt = 0;
    for (const route of node.routes) if (route.kind === 'relay') relay.wake(route);
    await stateOf(nodeId).probing;
    await probe(nodeId, true);
    return view(node);
  };

  const rename = (nodeId: string, name: string) => registry.update(nodeId, (node) => ({ ...node, name: name.trim().slice(0, 80) || node.name }));

  const setAuto = (nodeId: string, auto: boolean) => registry.update(nodeId, (node) => ({ ...node, auto }));

  const revokeOn = async (node: NodeRecord, token: string) => {
    for (const route of node.routes) {
      const connection = openRouteConnection(route, context);
      try {
        const health = await sendToNode(connection, { path: '/health', timeoutMs: isRelay(route) ? RELAY_PROBE_TIMEOUT_MS : PROBE_TIMEOUT_MS });
        if (parseJsonAnswer(health, healthSchema)?.serverId !== node.serverId) continue;
        if (await revokeOnNode(node, connection, token)) return true;
      } catch {
        continue;
      } finally {
        connection.close();
      }
    }
    return false;
  };

  const remove = (nodeId: string, { pendingOnly = false }: { pendingOnly?: boolean } = {}) => oneChangeAtATime(async () => {
    if (isBlocked()) throw new NodeError('refused_by_policy', 'The administrator turned off other machines');
    const node = (await registry.machines()).find((entry) => entry.id === nodeId);
    if (!node) return null;
    if (pendingOnly && (node.removal !== 'pending' || node.windows?.length)) return { removed: false, revoked: false };
    const token = await registry.tokenOf(nodeId);
    const revoked = token && isHubLinked(node) ? await revokeOn(node, token) : !isHubLinked(node);
    if (pendingOnly && !revoked) return { removed: false, revoked: false };
    forget(nodeId, node.routes);
    linkFailures.delete(nodeId);
    await registry.remove(nodeId);
    return { removed: true, revoked };
  });

  const close = () => {
    closed = true;
    for (const nodeId of [...states.keys()]) forget(nodeId);
    relay.close();
  };

  const verifiedRoute = (node: NodeRecord, state: NodeState) => node.routes.find((route) => JSON.stringify(route) === state.routeKey);

  const currentConnection = async (nodeId: string) => {
    const state = states.get(nodeId);
    const node = (await readKnown()).find((entry) => entry.id === nodeId);
    const route = state && node ? verifiedRoute(node, state) : undefined;
    if (state && node && state.routeKey !== null && !route) {
      state.reach = 'checking';
      state.route = null;
      state.routeKey = null;
      state.status = null;
      void probe(nodeId, true);
      return null;
    }
    if (!state || !route || (state.reach !== 'online' && state.reach !== 'needs_update')) return null;
    return { connection: connectionFor(state, route), route };
  };

  const request = (nodeId: string, { headers = {}, timeoutMs, signal: parentSignal, ...rest }: StreamRequest, { requireSecureRoute = false }: { requireSecureRoute?: boolean } = {}) => {
    const signal = nodeRequestSignal(timeoutMs, parentSignal);
    const send = async () => {
      let selected = await currentConnection(nodeId);
      if (!selected && signal && !signal.aborted && !isBlocked() && (await readKnown()).some((node) => node.id === nodeId && (states.get(nodeId)?.probing || needsDemandProbe(node)))) {
        await probeForDemand(nodeId, signal, true);
        selected = await currentConnection(nodeId);
      }
      if (signal?.aborted) throw nodeTimedOut();
      if (!selected) {
        const state = states.get(nodeId);
        throw new NodeError(state?.errorCode ?? 'node_unreachable', state?.error ?? 'The machine cannot be reached right now');
      }
      if (requireSecureRoute && !routeCarriesSecrets(selected.route)) throw new NodeError('insecure_route', INSECURE_FILE_ROUTE);
      const token = await registry.tokenOf(nodeId);
      if (signal?.aborted) throw nodeTimedOut();
      if (!token) throw new NodeError('node_refused', 'The hub holds no token for this machine');
      const answer = await selected.connection.request({ ...rest, signal, headers: { ...headers, authorization: `Bearer ${token}` } });
      if (answer.status === 401) void probe(nodeId, true);
      return answer;
    };
    return signal ? withinDeadline(signal, send) : send();
  };

  const openSocket = async (nodeId: string, target: Omit<SocketTarget, 'headers'>) => {
    const selected = await currentConnection(nodeId);
    if (!selected) throw new NodeError('node_unreachable', 'The machine cannot be reached right now');
    const token = await registry.tokenOf(nodeId);
    if (!token) throw new NodeError('node_refused', 'The hub holds no token for this machine');
    return selected.connection.openSocket({ ...target, headers: { authorization: `Bearer ${token}` } });
  };

  const hostOf = (nodeId: string) => {
    const state = states.get(nodeId);
    const node = known.nodes.find((entry) => entry.id === nodeId);
    const route = state && node ? verifiedRoute(node, state) : undefined;
    return route ? connectionFor(stateOf(nodeId), route).host : 'node';
  };

  const want = (nodeId: string) => {
    if (isBlocked()) return;
    const state = stateOf(nodeId);
    const wasWanted = isWanted(nodeId);
    state.wantedAt = now();
    const node = known.nodes.find((entry) => entry.id === nodeId);
    if (node && needsDemandProbe(node)) void probe(nodeId, true);
    if (!wasWanted) changed(nodeId);
  };

  const isWanted = (nodeId: string) => now() - (states.get(nodeId)?.wantedAt ?? -Infinity) < WANT_HOLD_MS;

  const setControlConnected = (nodeId: string, connected: boolean) => {
    const state = states.get(nodeId);
    if (!state || state.controlConnected === connected) return;
    state.controlConnected = connected;
    if (!connected && state.route !== 'relay') schedule(nodeId, 0);
  };

  const acceptStatus = <Status,>(nodeId: string, value: Status) => {
    const state = states.get(nodeId);
    const parsed = statusSchema.safeParse(value);
    if (!state || !parsed.success || state.reach !== 'online') return false;
    const node = known.nodes.find((entry) => entry.id === nodeId);
    if (node && parsed.data.serverId !== node.serverId) return false;
    state.status = parsed.data;
    state.checkedAt = now();
    return true;
  };

  const liveOf = (nodeId: string) => {
    const state = states.get(nodeId);
    return { reach: state?.reach ?? 'checking', route: state?.route ?? null, status: state?.status ?? null, projects: state?.projects ?? null, checkedAt: state?.checkedAt ?? null };
  };

  const probeForDemand = async (nodeId: string, signal: AbortSignal, routeOnly: boolean) => {
    const probeAlreadyRunning = states.get(nodeId)?.probing;
    if (signal.aborted) return;
    await probe(nodeId, true, routeOnly);
    const live = liveOf(nodeId);
    if (probeAlreadyRunning && !signal.aborted && live.reach !== 'refused' && live.route === null) await probe(nodeId, true, routeOnly);
  };
  const demandStatus = async (nodeId: string, timeoutMs: number) => {
    const signal = AbortSignal.timeout(timeoutMs);
    await withinDeadline(signal, () => probeForDemand(nodeId, signal, false)).catch(() => undefined);
    return signal.aborted ? null : liveOf(nodeId).status;
  };

  const onChange = (listener: (nodeId: string) => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };

  const routeIsSecure = (node: NodeRecord) => {
    const state = states.get(node.id);
    return Boolean(state && (state.reach === 'online' || state.reach === 'needs_update') && routeCarriesSecrets(verifiedRoute(node, state)));
  };

  return {
    start, list, add, link, retry, rename, setAuto, remove, close,
    known: readKnown,
    isKnown: async (nodeId: string) => (await readKnown()).some((entry) => entry.id === nodeId),
    reachOf: (nodeId: string) => states.get(nodeId)?.reach ?? null,
    request, openSocket, hostOf, want, isWanted, setControlConnected, acceptStatus, liveOf, routeIsSecure, demandStatus, onChange,
    tokenOf: (nodeId: string) => registry.tokenOf(nodeId),
    isBlocked,
  };
}

export type NodesHost = ReturnType<typeof createNodesHost>;
