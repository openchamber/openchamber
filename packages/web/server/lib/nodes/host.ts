import { z } from 'zod';

import { createNodeEnrollment, revokeOnNode } from './enroll.js';
import type { EnrollRequest, HubIdentity } from './enroll.js';
import { NodeError, failureCode } from './errors.js';
import type { NodeRecord, NodeRegistry, NodeRoute } from './registry.js';
import { openRouteConnection, parseJsonAnswer, sendToNode } from './transport.js';
import type { RouteConnection } from './transport.js';

const PROBE_TIMEOUT_MS = 5_000;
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
  connection: { key: string; value: RouteConnection } | null;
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

const routeLabel = (route: NodeRoute) => (route.kind === 'direct' ? new URL(route.url).host : `${route.destination} → 127.0.0.1:${route.port}`);

export function createNodesHost({ registry, hubIdentity, controlDirectory, installSpec, now = Date.now, logger = console, isBlocked }: {
  installSpec: () => string;
  registry: NodeRegistry;
  hubIdentity: () => Promise<HubIdentity>;
  controlDirectory: string | null;
  now?: () => number;
  logger?: Pick<Console, 'warn'>;
  isBlocked: () => boolean;
}) {
  const states = new Map<string, NodeState>();
  const enrollment = createNodeEnrollment({ hubIdentity, controlDirectory, installSpec });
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
      state = { reach: 'checking', route: null, routeIndex: null, status: null, projects: null, projectsReadAt: 0, error: null, errorCode: null, failures: 0, checkedAt: null, timer: null, probing: null, connection: null };
      states.set(nodeId, state);
    }
    return state;
  };

  const connectionFor = (state: NodeState, route: NodeRoute) => {
    const key = JSON.stringify(route);
    if (state.connection?.key === key) return state.connection.value;
    state.connection?.value.close();
    const value = openRouteConnection(route, controlDirectory);
    state.connection = { key, value };
    return value;
  };

  const forget = (nodeId: string) => {
    const state = states.get(nodeId);
    if (!state) return;
    if (state.timer) clearTimeout(state.timer);
    state.connection?.value.close();
    states.delete(nodeId);
  };

  const schedule = (nodeId: string, delayMs: number) => {
    const state = states.get(nodeId);
    if (!state || closed) return;
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.timer = null;
      void probe(nodeId);
    }, delayMs);
    state.timer.unref?.();
  };

  const probeRoute = async (node: NodeRecord, state: NodeState, route: NodeRoute, token: string | null) => {
    const connection = connectionFor(state, route);
    const health = await sendToNode(connection, { path: '/health', timeoutMs: PROBE_TIMEOUT_MS });
    const parsed = health.status === 200 ? parseJsonAnswer(health, healthSchema) : null;
    if (!parsed) throw new NodeError('node_unreachable', 'No OpenChamber answered on this route');
    if (parsed.serverId !== node.serverId) throw new NodeError('server_mismatch', 'A different OpenChamber answers on this route now');
    if (!token) throw new NodeError('node_refused', 'The hub holds no token for this machine');
    const answer = await sendToNode(connection, { path: '/api/openchamber/node/status', headers: { authorization: `Bearer ${token}` }, timeoutMs: PROBE_TIMEOUT_MS });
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

  const probeOnce = async (nodeId: string) => {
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
    const token = await registry.tokenOf(nodeId);
    let lastError: string | null = null;
    let lastCode: string | null = null;
    let refused = false;
    for (const [index, route] of node.routes.entries()) {
      try {
        const result = await probeRoute(node, state, route, token);
        state.reach = result.reach;
        state.route = route.kind;
        state.routeIndex = index;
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
        schedule(nodeId, ONLINE_INTERVAL_MS);
        return;
      } catch (error) {
        const code = failureCode(error);
        if (code === 'node_refused' || code === 'server_mismatch') refused = true;
        lastError = error instanceof Error ? error.message : String(error);
        lastCode = code;
      }
    }
    state.reach = refused ? 'refused' : 'unreachable';
    state.route = null;
    state.routeIndex = null;
    state.status = null;
    state.error = lastError;
    state.errorCode = lastCode;
    state.failures += 1;
    state.checkedAt = now();
    schedule(nodeId, Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** (state.failures - 1)));
  };

  const probe = (nodeId: string) => {
    const state = stateOf(nodeId);
    if (!state.probing) {
      state.probing = probeOnce(nodeId).catch((error) => {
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
    for (const node of await registry.list()) void probe(node.id);
  };

  const list = async () => (await registry.list()).map(view);

  const add = (request: EnrollRequest) => oneChangeAtATime(async () => {
    if (isBlocked()) throw new NodeError('refused_by_policy', 'The administrator turned off other machines');
    const enrolled = await enrollment.enroll(request);
    const { node, updated } = await registry.add(enrolled);
    const state = stateOf(node.id);
    state.projectsReadAt = 0;
    state.failures = 0;
    await state.probing;
    await probe(node.id);
    return { node: view(node), updated };
  });

  const retry = async (nodeId: string) => {
    const node = (await registry.list()).find((entry) => entry.id === nodeId);
    if (!node) return null;
    stateOf(nodeId).projectsReadAt = 0;
    await probe(nodeId);
    return view(node);
  };

  const rename = (nodeId: string, name: string) => registry.update(nodeId, (node) => ({ ...node, name: name.trim().slice(0, 80) || node.name }));

  const setAuto = (nodeId: string, auto: boolean) => registry.update(nodeId, (node) => ({ ...node, auto }));

  const revokeOn = async (node: NodeRecord, token: string) => {
    for (const route of node.routes) {
      const connection = openRouteConnection(route, controlDirectory);
      try {
        const health = await sendToNode(connection, { path: '/health', timeoutMs: PROBE_TIMEOUT_MS });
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
    forget(nodeId);
    await registry.remove(nodeId);
    return { removed: true, revoked };
  });

  const close = () => {
    closed = true;
    for (const nodeId of [...states.keys()]) forget(nodeId);
  };

  return { start, list, add, retry, rename, setAuto, remove, close };
}

export type NodesHost = ReturnType<typeof createNodesHost>;
