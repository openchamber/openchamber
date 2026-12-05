import { z } from 'zod';

import { createNodeEnrollment, revokeOnNode } from './enroll.js';
import type { EnrollRequest, HubIdentity } from './enroll.js';
import { NodeError, failureCode } from './errors.js';
import type { NodeRecord, NodeRegistry, NodeRoute } from './registry.js';
import { chooseRoute } from './route-choice.js';
import { createRelayTunnels } from './routes/relay.js';
import type { RelayTunnels } from './routes/relay.js';
import { openRouteConnection, parseJsonAnswer, sendToNode } from './transport.js';
import type { RouteConnection, RouteContext } from './transport.js';

const PROBE_TIMEOUT_MS = 5_000;
const RELAY_PROBE_TIMEOUT_MS = 15_000;
const RELAY_RECHECK_MS = 5 * 60_000;
const PROJECTS_TIMEOUT_MS = 15_000;
const ONLINE_INTERVAL_MS = 10_000;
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
  routeIndex: number | null;
  status: NodeLiveStatus | null;
  projects: NodeProjectEntry[] | null;
  projectsReadAt: number;
  error: string | null;
  errorCode: string | null;
  failures: number;
  checkedAt: number | null;
  timer: ReturnType<typeof setTimeout> | null;
  probing: Promise<void> | null;
  connections: Map<string, RouteConnection>;
}

export interface NodeView {
  id: string;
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
  projects: NodeProjectEntry[] | null;
  checkedAt: string | null;
}

const routeLabel = (route: NodeRoute) => {
  switch (route.kind) {
    case 'direct': return new URL(route.url).host;
    case 'ssh': return `${route.destination} → 127.0.0.1:${route.port}`;
    case 'relay': return `relay ${new URL(route.relayUrl).host}`;
  }
};

const isRelay = (route: NodeRoute) => route.kind === 'relay';

export function createNodesHost({ registry, hubIdentity, controlDirectory, installSpec, relayClient, relay: givenRelay, headstart, now = Date.now, logger = console, isBlocked }: {
  installSpec: () => string;
  registry: NodeRegistry;
  hubIdentity: () => Promise<HubIdentity>;
  controlDirectory: string | null;
  relayClient: { appVersion: string; platform: string };
  relay?: RelayTunnels;
  headstart?: (() => Promise<void>) | undefined;
  now?: () => number;
  logger?: Pick<Console, 'warn'>;
  isBlocked: () => boolean;
}) {
  const states = new Map<string, NodeState>();
  const relay = givenRelay ?? createRelayTunnels(relayClient);
  const context: RouteContext = { controlDirectory, relay };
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
      state = { reach: 'checking', route: null, routeIndex: null, status: null, projects: null, projectsReadAt: 0, error: null, errorCode: null, failures: 0, checkedAt: null, timer: null, probing: null, connections: new Map() };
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

  const probeOnce = async (nodeId: string, demand: boolean) => {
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
      probe: (route) => probeRoute(node, state, route, token),
      headstart,
    });
    if (closed) return;
    const { winner } = choice;
    if (winner) {
      const { result } = winner;
      state.reach = result.reach;
      state.route = winner.route.kind;
      state.routeIndex = winner.index;
      state.status = result.status;
      state.error = null;
      state.errorCode = null;
      state.failures = 0;
      state.checkedAt = now();
      if (result.status && token && now() - state.projectsReadAt >= PROJECTS_MAX_AGE_MS) {
        state.projects = (await readProjects(result.connection, token).catch(() => null)) ?? state.projects;
        state.projectsReadAt = now();
      }
      const last = result.status ? { version: result.status.version, platform: result.status.platform, capabilities: result.status.capabilities } : node.last;
      await registry.update(nodeId, (entry) => ({ ...entry, lastSeenAt: new Date(now()).toISOString(), last }));
      if (!isRelay(winner.route)) schedule(nodeId, ONLINE_INTERVAL_MS);
      else if (hasNonRelay) schedule(nodeId, RELAY_RECHECK_MS);
      return;
    }
    if (wasOnRelay && !includeRelay) {
      schedule(nodeId, RELAY_RECHECK_MS);
      return;
    }
    const last = choice.failures.at(-1) ?? null;
    state.reach = choice.failures.some(({ error }) => ['node_refused', 'server_mismatch'].includes(failureCode(error) ?? '')) ? 'refused' : 'unreachable';
    state.route = null;
    state.routeIndex = null;
    state.status = null;
    state.error = last ? last.error.message : null;
    state.errorCode = last ? failureCode(last.error) : null;
    state.failures += 1;
    state.checkedAt = now();
    if (hasNonRelay) schedule(nodeId, Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** (state.failures - 1)));
  };

  const probe = (nodeId: string, demand: boolean) => {
    const state = stateOf(nodeId);
    if (!state.probing) {
      state.probing = probeOnce(nodeId, demand).catch((error) => {
        logger.warn?.(`[nodes] probing machine ${nodeId} failed: ${failureCode(error) ?? 'error'}`);
      }).finally(() => { state.probing = null; });
    }
    return state.probing;
  };

  const view = (node: NodeRecord): NodeView => {
    const state = states.get(node.id);
    return {
      id: node.id,
      name: node.name,
      serverId: node.serverId,
      source: node.source,
      routes: node.routes.map((route) => ({ kind: route.kind, label: routeLabel(route), url: route.kind === 'direct' ? route.url : null })),
      auto: node.auto,
      addedAt: node.addedAt,
      lastSeenAt: node.lastSeenAt,
      last: node.last,
      reach: state?.reach ?? 'checking',
      route: state?.route ?? null,
      error: state?.error ?? null,
      errorCode: state?.errorCode ?? null,
      slots: state?.status?.slots ?? null,
      projects: state?.projects ?? null,
      checkedAt: state?.checkedAt ? new Date(state.checkedAt).toISOString() : null,
    };
  };

  const start = async () => {
    for (const node of await registry.list()) void probe(node.id, false);
  };

  const needsDemandProbe = (node: NodeRecord) => {
    if (!node.routes.some(isRelay)) return false;
    const state = states.get(node.id);
    if (!state) return true;
    if (state.probing || (state.route !== null && state.route !== 'relay')) return false;
    return state.checkedAt === null || now() - state.checkedAt >= ONLINE_INTERVAL_MS;
  };

  const list = async () => {
    const nodes = await registry.list();
    if (!isBlocked()) for (const node of nodes) if (needsDemandProbe(node)) void probe(node.id, true);
    return nodes.map(view);
  };

  const add = (request: EnrollRequest) => oneChangeAtATime(async () => {
    if (isBlocked()) throw new NodeError('refused_by_policy', 'The administrator turned off other machines');
    const enrolled = await enrollment.enroll(request);
    const { node, updated } = await registry.add(enrolled);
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

  const remove = (nodeId: string) => oneChangeAtATime(async () => {
    if (isBlocked()) throw new NodeError('refused_by_policy', 'The administrator turned off other machines');
    const node = (await registry.list()).find((entry) => entry.id === nodeId);
    if (!node) return null;
    const token = await registry.tokenOf(nodeId);
    const revoked = token ? await revokeOn(node, token) : false;
    forget(nodeId, node.routes);
    await registry.remove(nodeId);
    return { removed: true, revoked };
  });

  const close = () => {
    closed = true;
    for (const nodeId of [...states.keys()]) forget(nodeId);
    relay.close();
  };

  return { start, list, add, retry, rename, setAuto, remove, close };
}

export type NodesHost = ReturnType<typeof createNodesHost>;
