import { z } from 'zod';
import { publicKind } from '../../node-failure.js';
import { activityOf } from '../node-self/resources.js';
import { createNodeEnrollment, readRelayCandidate, revokeOnNode } from './enroll.js';
import { failureCode, failureMessage, isRouteRefusal, NodeError } from './errors.js';
import { ONLINE_INTERVAL_MS, staleReport, statusSchema } from './live-status.js';
import { classifyNodeRoute, isClassifierWrite, isMachineProviderSetup, isMachineSignInRoute, isPluginContentWrite } from './policy.js';
import { projectsSchema } from './project-report.js';
import { isHubLinked, mergeRoutes } from './registry.js';
import { chooseRoute } from './route-choice.js';
import { INSECURE_FILE_ROUTE, routeCarriesSecrets } from './route-privacy.js';
import { createRelayTunnels } from './routes/relay.js';
import { bindingsOf, satelliteViewsOf } from './satellites.js';
import { nodeRequestSignal, nodeTimedOut, openRouteConnection, parseJsonAnswer, sendToNode, withinDeadline } from './transport.js';
import { absorbWindows } from './windows.js';
import type { NodeProjectEntry, NodeSidebarEntry } from './project-report.js';
import type { NodeRecord, NodeRoute } from './registry.js';
import type { RouteConnection, RouteContext } from '../../../contracts/lib/nodes/transport.js';
import type * as API from '../../../contracts/lib/nodes/host.js';
export type * from '../../../contracts/lib/nodes/host.js';
export { publicKind };

export const NODE_SESSION_READ_TIMEOUT_MS = 30000;
const minute = 60000;
const directProbe = 5000;
const deadline = NODE_SESSION_READ_TIMEOUT_MS - directProbe;
const cooldown = 2000;
type Live = z.infer<typeof statusSchema>;
type Report = { projects: NodeProjectEntry[] | null; sidebar: NodeSidebarEntry | null; chatsRoots: string[] | null };
type Host = ReturnType<typeof API.createNodesHost>;
type Selected = { connection: RouteConnection; route: NodeRoute };
type Probed = { connection: RouteConnection; status: Live | null };
type Verified = { node: NodeRecord; route: NodeRoute; token: string; status: Live | null };
interface State {
  reach: API.NodeReach; route: NodeRoute['kind'] | null; routeKey: string | null; status: Live | null; report: Report; reportedAt: number;
  reading: Promise<void> | null; error: string | null; errorCode: string | null; failures: number; checkedAt: number | null;
  timer: ReturnType<typeof setTimeout> | undefined; probing: Promise<boolean> | null; probedAt: number | null; connections: Map<string, RouteConnection>;
  controlled: boolean; wantedAt: number; demandAt: number; retryAt: number; demandsRelay: boolean;
}
const health = z.object({ serverId: z.string().optional() });
const noReport = (): Report => ({ projects: null, sidebar: null, chatsRoots: null });
const newState = (): State => ({
  reach: 'checking', route: null, routeKey: null, status: null, report: noReport(), reportedAt: -Infinity, reading: null, error: null, errorCode: null,
  failures: 0, checkedAt: null, timer: undefined, probing: null, probedAt: null, connections: new Map(), controlled: false, wantedAt: -Infinity, demandAt: -Infinity,
  retryAt: -Infinity, demandsRelay: false,
});
const isRelay = (route: NodeRoute) => route.kind === 'relay';
const keyOf = (route: NodeRoute) => JSON.stringify(route);
const same = <Value,>(a: Value, b: Value) => JSON.stringify(a) === JSON.stringify(b);
const probeTime = (route: NodeRoute) => isRelay(route) ? 15000 : directProbe;
const turnedOff = () => new NodeError('refused_by_policy', 'The administrator turned off other machines');
const unavailable = () => new NodeError('node_unreachable', 'The machine is unavailable');
const noAnswer = () => new NodeError('node_unreachable', 'The machine cannot be reached right now');
const noToken = () => new NodeError('node_refused', 'The hub holds no token for this machine');
function describe(route: NodeRoute) {
  const kind = publicKind(route.kind);
  if (route.kind === 'direct') return { kind, label: new URL(route.url).host, url: route.url };
  if (route.kind === 'relay') return { kind, label: `relay ${new URL(route.relayUrl).host}`, url: null };
  return { kind, label: route.kind === 'ssh' ? `${route.destination} → 127.0.0.1:${route.port}` : 'SSH', url: null };
}
const writesSecret = (method: string, path: string) => isPluginContentWrite(method, path) || isMachineSignInRoute(method, path) ||
  isClassifierWrite(method, path) || isMachineProviderSetup(method, path) || /^(?:POST|PATCH|PUT)$/i.test(method) && /^\/api\/config\/mcp(?:\/|$)/i.test(path);

export const createNodesHost: typeof API.createNodesHost = ({
  registry, hubIdentity, controlDirectory, installSpec, relayClient, relay = createRelayTunnels(relayClient), forward = null, headstart, now = Date.now,
  logger = console, isBlocked, satelliteView = (node, status) => satelliteViewsOf(bindingsOf(node), status),
}) => {
  const states = new Map<string, State>();
  const listeners = new Set<(node: string, reread: boolean) => void>();
  const linkFailures = new Map<string, NodeError>();
  const rereads = new Set<string>();
  const context: RouteContext = { controlDirectory, relay, forward };
  const enrollment = createNodeEnrollment({ hubIdentity, context, installSpec });
  let cache = { nodes: new Array<NodeRecord>(), readAt: -Infinity };
  let loading: Promise<NodeRecord[]> | null = null;
  let changes = Promise.resolve();
  let closed = false;

  function expireKnown() {
    cache = { nodes: cache.nodes, readAt: -Infinity };
    loading = null;
  }
  function changed(node: string, reread = false) { for (const listener of listeners) listener(node, reread); }
  async function known(): Promise<NodeRecord[]> {
    if (now() - cache.readAt < 2000) return cache.nodes;
    if (loading) return loading;
    const before = cache;
    async function load() {
      const nodes = await registry.list();
      if (cache !== before) return known();
      cache = { nodes, readAt: now() };
      return nodes;
    }
    const read = load().finally(() => { if (loading === read) loading = null; });
    loading = read;
    return read;
  }
  const cached = (id: string) => cache.nodes.find(node => node.id === id);
  function inOrder<Result>(work: () => Promise<Result>) {
    const run = changes.then(work);
    changes = run.then(() => undefined, () => undefined);
    return run;
  }
  function stateOf(id: string) {
    const state = states.get(id) ?? newState();
    states.set(id, state);
    return state;
  }
  const isLive = (id: string, state: State) => !closed && states.get(id) === state;
  const isWanted = (id: string) => now() - (states.get(id)?.wantedAt ?? -Infinity) < 5 * minute;
  function connectionFor(state: State, route: NodeRoute, serverId: string) {
    const existing = state.connections.get(keyOf(route));
    if (existing) return existing;
    const connection = openRouteConnection(route, context);
    connection.expect?.(serverId);
    state.connections.set(keyOf(route), connection);
    return connection;
  }
  function drop(id: string) {
    const state = states.get(id);
    if (!state) return false;
    clearTimeout(state.timer);
    for (const connection of state.connections.values()) connection.close();
    states.delete(id);
    expireKnown();
    return true;
  }
  function forget(id: string, routes: NodeRoute[] = []) {
    for (const route of routes) if (route.kind === 'relay') relay.retire(route);
    if (drop(id)) changed(id);
  }
  function schedule(id: string, ms: number) {
    const state = states.get(id);
    if (!state || closed) return;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.timer = undefined;
      void probe(id);
    }, ms);
    state.timer.unref();
  }

  async function probeRoute(node: NodeRecord, state: State, route: NodeRoute, token: string | null, signal?: AbortSignal, confirm = false): Promise<Probed> {
    const connection = connectionFor(state, route, node.serverId);
    const timeoutMs = probeTime(route);
    const greeting = await sendToNode(connection, { path: '/health', timeoutMs, signal });
    const serverId = greeting.status === 200 ? parseJsonAnswer(greeting, health)?.serverId : null;
    if (!serverId) throw new NodeError('node_unreachable', 'No OpenChamber answered on this route');
    if (serverId !== node.serverId) throw new NodeError('server_mismatch', 'A different OpenChamber answers on this route now');
    if (!isLive(node.id, state) || isBlocked()) throw unavailable();
    if (!token) throw noToken();
    const path = confirm ? '/api/openchamber/node/status?confirm=1' : '/api/openchamber/node/status';
    const answer = await sendToNode(connection, { path, headers: { authorization: `Bearer ${token}` }, timeoutMs, signal });
    if (answer.status === 404) return { connection, status: null };
    if (answer.status === 401 || answer.status === 403) throw new NodeError('node_refused', "The machine no longer accepts the hub's token; add it again");
    const status = answer.status === 200 ? parseJsonAnswer(answer, statusSchema) : null;
    if (!status) throw new NodeError('node_unreachable', `The machine answered its status with ${answer.status}`);
    if (status.serverId !== node.serverId) throw new NodeError('server_mismatch', 'A different OpenChamber answered the status request');
    return { connection, status };
  }
  async function fetchReport(connection: RouteConnection, token: string, previous: NodeProjectEntry[] | null, signal?: AbortSignal) {
    const headers = { authorization: `Bearer ${token}` };
    const answer = await sendToNode(connection, { path: '/api/openchamber/node/projects', headers, timeoutMs: 15000, signal });
    const read = answer.status === 200 ? parseJsonAnswer(answer, projectsSchema) : null;
    if (!read) return null;
    const projects = read.projects.map(project => {
      if (!project.worktreesUnread) return project;
      const last = previous?.find(entry => entry.directory === project.directory && entry.projectId === project.projectId);
      return { ...project, worktrees: last?.worktrees ?? [] };
    });
    return { projects, sidebar: read.sidebar ?? null, chatsRoots: read.chatsRoots ?? null };
  }
  async function readReport(id: string, state: State, connection: RouteConnection, token: string) {
    try {
      const report = await fetchReport(connection, token, state.report.projects);
      if (!report || !isLive(id, state) || same(state.report, report)) return;
      state.report = report;
      changed(id, true);
    } catch { return; } finally {
      state.reportedAt = now();
      state.reading = null;
    }
  }
  function saveLast(node: NodeRecord, state: State, status: Live | null) {
    const last = status ? { version: status.version, platform: status.platform, capabilities: status.capabilities, ...(status.icon && { icon: status.icon }) } : node.last;
    if (node.lastSeenAt && now() - Date.parse(node.lastSeenAt) < minute && same(node.last, last)) return;
    registry.update(node.id, entry => isLive(node.id, state) && entry.clientId === node.clientId
      ? { ...entry, lastSeenAt: new Date(now()).toISOString(), last } : entry, true)
      .catch(() => logger.warn?.(`[nodes] could not save the last status of machine ${node.id}`));
  }
  function connected(node: NodeRecord, state: State, route: NodeRoute, { connection, status }: Probed, token: string | null, announce: boolean) {
    const { reach, route: kind } = state;
    Object.assign(state, {
      reach: status ? 'online' : 'needs_update', route: route.kind, routeKey: keyOf(route), status, error: null, errorCode: null, failures: 0, checkedAt: now(),
    } satisfies Partial<State>);
    if (announce || state.reach !== reach || state.route !== kind) changed(node.id, true);
    if (!state.reading && status && token && now() - state.reportedAt >= minute) state.reading = readReport(node.id, state, connection, token);
    saveLast(node, state, status);
    if (!isLive(node.id, state)) return false;
    if (!isRelay(route)) schedule(node.id, state.controlled ? minute : ONLINE_INTERVAL_MS);
    else if (!node.routes.every(isRelay)) schedule(node.id, 5 * minute);
    return status !== null;
  }
  function disconnected(node: NodeRecord, state: State, errors: Error[]) {
    const { reach, route } = state;
    const refusal = errors.find(error => isRouteRefusal(failureCode(error)));
    const error = refusal ?? errors.at(-1);
    const failures = state.failures + 1;
    Object.assign(state, {
      reach: refusal ? 'refused' : 'unreachable', route: null, routeKey: null, status: null, error: error?.message ?? null,
      errorCode: error ? failureCode(error) : null, failures, checkedAt: now(),
    } satisfies Partial<State>);
    if (!node.routes.every(isRelay)) schedule(node.id, Math.min(5 * minute, 15000 * 2 ** (failures - 1)));
    if (state.reach !== reach || route !== null) changed(node.id, true);
  }
  async function probeOnce(id: string, state: State, demand: boolean) {
    const signal = AbortSignal.timeout(deadline);
    const node = (await registry.list()).find(entry => entry.id === id);
    if (!isLive(id, state)) return;
    if (!node) return forget(id);
    if (isBlocked()) return schedule(id, 5 * minute);
    const current = new Set(node.routes.map(keyOf));
    for (const [key, connection] of state.connections) if (!current.has(key)) {
      connection.close();
      state.connections.delete(key);
    }
    const onRelay = state.route === 'relay';
    let includeRelay = demand || state.demandsRelay || state.route !== null && !onRelay;
    if (!includeRelay && node.routes.every(isRelay)) return;
    const token = await registry.tokenOf(id);
    async function attempt(route: NodeRoute) {
      if (!node || !isLive(id, state) || isBlocked()) throw new NodeError('node_removed', 'The machine is unavailable');
      return probeRoute(node, state, route, token, signal);
    }
    let { winner, failures } = await chooseRoute({ routes: node.routes, includeRelay, probe: attempt, headstart });
    if (!winner && !includeRelay && state.demandsRelay && node.routes.some(isRelay)) {
      includeRelay = true;
      const fallback = await chooseRoute({ routes: node.routes.filter(isRelay), includeRelay, probe: attempt });
      winner = fallback.winner;
      failures = [...failures, ...fallback.failures];
    }
    if (!isLive(id, state)) return;
    if (winner) return connected(node, state, winner.route, winner.result, token, false);
    if (onRelay && !includeRelay) schedule(id, 5 * minute);
    else disconnected(node, state, failures.map(failure => failure.error));
  }
  function probe(id: string, demand = false, verified?: Verified) {
    const state = stateOf(id);
    if (demand) state.demandsRelay = true;
    if (state.probing) return state.probing;
    state.probedAt = now();
    async function run() {
      await Promise.resolve();
      let online = false;
      try {
        if (!verified) online = await probeOnce(id, state, demand) ?? false;
        else if (isLive(id, state) && isBlocked()) schedule(id, 5 * minute);
        else if (isLive(id, state)) {
          const { node, route, token, status } = verified;
          connected(node, state, route, { connection: connectionFor(state, route, node.serverId), status }, token, true);
        }
      } catch (error) { logger.warn?.(`[nodes] probing machine ${id} failed: ${failureCode(error) ?? 'error'}`); }
      state.probing = null;
      state.demandsRelay = false;
      return online;
    }
    state.probing = run();
    return state.probing;
  }
  async function demandRoute(id: string, signal: AbortSignal, retrying = false) {
    const state = stateOf(id);
    if (isBlocked() || signal.aborted) return;
    if (!state.probing && state.reach === 'unreachable' && now() - (retrying ? state.retryAt : state.demandAt) < cooldown) return;
    state.demandAt = now();
    if (retrying) state.retryAt = state.demandAt;
    await withinDeadline(signal, () => probe(id, true));
  }
  function needsProbe(node: NodeRecord) {
    if (!node.routes.some(isRelay)) return false;
    const state = states.get(node.id);
    if (!state) return true;
    if (state.probing || state.route !== null && state.route !== 'relay') return false;
    return state.checkedAt === null || now() - state.checkedAt >= ONLINE_INTERVAL_MS;
  }

  function view(node: NodeRecord): API.NodeView {
    const { id, name, serverId, source, auto, agents, addedAt, lastSeenAt, last } = node;
    const { reach, route, status, report, error, errorCode, checkedAt } = states.get(id) ?? newState();
    const failure = reach === 'refused' ? linkFailures.get(id) : undefined;
    const revoked = failure?.code === 'account_access_revoked' ? failure : undefined;
    const icon = status?.icon ?? last?.icon;
    return {
      id, linked: true, ...(icon && { icon }), removal: node.removal ?? null, name, serverId, source, routes: node.routes.map(describe), auto, agents,
      addedAt, lastSeenAt, last, reach, route: route && publicKind(route), error: revoked?.message ?? error, errorCode: revoked?.code ?? errorCode,
      activity: activityOf(reach === 'online' ? status : null), running: status?.running ?? status?.slots.busy ?? null,
      slots: status?.slots ?? null, models: status?.models ?? null, projects: report.projects, satellite: satelliteView(node, status?.satellite),
      checkedAt: checkedAt ? new Date(checkedAt).toISOString() : null,
    };
  }
  function shown(node: NodeRecord): API.NodeView {
    if (isHubLinked(node)) return view(node);
    const failure = linkFailures.get(node.id);
    const reach = failure ? 'unreachable' : 'checking';
    return {
      ...view({ ...node, routes: [] }), linked: false, reach: node.hubLink === 'needs_update' ? 'needs_update' : reach,
      error: failure?.message ?? null, errorCode: failure?.code ?? null,
    };
  }
  const refused = (node: NodeRecord) => states.get(node.id)?.reach === 'refused';
  const needsLink = (node: NodeRecord) => Boolean(node.windows?.length) && (!isHubLinked(node) || refused(node));

  async function addRelay(node: NodeRecord, state: State, { route, enrollment: { token, routes } }: Enrolled) {
    const usable = () => isLive(node.id, state) && !isBlocked();
    const found = await readRelayCandidate(connectionFor(state, route, node.serverId), token, node.serverId);
    const fallback = found ?? routes.find(isRelay);
    if (fallback?.kind !== 'relay' || !relay.allows(fallback) || !usable()) return;
    const updated = await registry.update(node.id, entry => isLive(node.id, state) && entry.clientId === node.clientId && entry.routes.some(saved => same(saved, route))
      ? { ...entry, routes: mergeRoutes([fallback], entry.routes) } : entry);
    if (updated?.clientId !== node.clientId || !updated.routes.some(saved => same(saved, fallback)) || !usable()) return;
    expireKnown();
    await probeRoute(node, state, fallback, token);
  }
  type Enrolled = Awaited<ReturnType<typeof enrollment.enroll>>;
  async function save(result: Enrolled, recordId?: string) {
    const { route, connection, enrollment: { token } } = result;
    const saved = await registry.add(result.enrollment, recordId ? { recordId } : {}).catch(error => {
      connection.close();
      throw error;
    });
    const { node } = saved;
    if (closed) {
      connection.close();
      return saved;
    }
    drop(node.id);
    expireKnown();
    const state = stateOf(node.id);
    connection.expect?.(node.serverId);
    state.connections.set(keyOf(route), connection);
    state.wantedAt = now();
    const { success, data: status = null } = statusSchema.safeParse(result.status);
    await probe(node.id, true, success || result.status === null ? { node, route, token, status } : undefined);
    if (state.reach === 'online' && state.routeKey === keyOf(route) && !isRelay(route) && !isBlocked() && isLive(node.id, state)) {
      addRelay(node, state, result).catch(() => undefined);
    }
    return saved;
  }
  async function linkOne(node: NodeRecord) {
    try {
      const secrets = await registry.windowSecretsOf(node.id);
      const machines = await registry.machines();
      const twin = (serverId: string) => machines.find(entry => entry.id !== node.id && entry.serverId === serverId && isHubLinked(entry) && !refused(entry));
      const windows = (node.windows ?? []).map(window => ({ window, secrets: secrets[window.hostId] }));
      const result = await enrollment.link({ name: node.name, serverId: node.serverId, windows }, serverId => twin(serverId) !== undefined);
      if (!('joins' in result)) await save(result, node.id);
      else {
        const target = twin(result.joins);
        if (!target) return;
        await registry.mutate(state => {
          absorbWindows(state, node.id, target.id);
          return { state, result: undefined };
        });
        expireKnown();
        changed(target.id);
      }
      linkFailures.delete(node.id);
    } catch (error) {
      const failure = error instanceof NodeError ? error : new NodeError('node_unreachable', failureMessage(error));
      const outdated = failure.code === 'needs_update';
      linkFailures.set(node.id, failure);
      if (outdated !== (node.hubLink === 'needs_update')) await registry.update(node.id, ({ hubLink: _link, ...entry }) => outdated ? { ...entry, hubLink: 'needs_update' } : entry);
      changed(node.id);
    }
  }
  const link: Host['link'] = (id = null) => inOrder(async () => {
    if (isBlocked()) throw turnedOff();
    const pending = (await registry.machines()).filter(node => (id === null || node.id === id) && needsLink(node));
    for (const node of pending) if (needsLink(node)) await linkOne(node);
    for (const node of await registry.list()) if (states.get(node.id)?.errorCode === 'ssh_not_connected') void probe(node.id, true);
    if (id === null) return null;
    const window = pending[0]?.windows?.[0]?.hostId;
    const found = (await registry.machines()).find(node => node.id === id || window !== undefined && node.windows?.some(entry => entry.hostId === window));
    return found ? shown(found) : null;
  });
  async function update(...change: Parameters<typeof registry.update>) {
    const updated = await registry.update(...change);
    if (updated) expireKnown();
    return updated;
  }
  async function revoke(node: NodeRecord, token: string) {
    for (const route of node.routes) {
      const connection = openRouteConnection(route, context);
      connection.expect?.(node.serverId);
      try {
        const answer = await sendToNode(connection, { path: '/health', timeoutMs: probeTime(route) });
        if (parseJsonAnswer(answer, health)?.serverId === node.serverId && await revokeOnNode(node, connection, token)) return true;
      } catch { continue; } finally { connection.close(); }
    }
    return false;
  }

  const verifiedRoute = (node?: NodeRecord, state?: State) => node?.routes.find(route => keyOf(route) === state?.routeKey);
  async function selectedRoute(id: string): Promise<Selected | null> {
    const state = states.get(id);
    const node = (await known()).find(entry => entry.id === id);
    const route = verifiedRoute(node, state);
    if (!state || !node) return null;
    if (route) return state.reach === 'online' || state.reach === 'needs_update' ? { connection: connectionFor(state, route, node.serverId), route } : null;
    if (state.routeKey !== null) {
      Object.assign(state, { reach: 'checking', route: null, routeKey: null, status: null } satisfies Partial<State>);
      void probe(id, true);
    }
    return null;
  }
  async function secureRoute(id: string, token: string, signal?: AbortSignal): Promise<Selected> {
    const node = (await known()).find(entry => entry.id === id);
    const state = states.get(id);
    if (!node || !state) throw unavailable();
    const { winner } = await chooseRoute({
      routes: node.routes.filter(routeCarriesSecrets), includeRelay: true, headstart, probe: route => probeRoute(node, state, route, token, signal),
    });
    if (!winner) throw new NodeError('insecure_route', 'Sign-in needs an HTTPS, SSH or relay connection to this machine.');
    if (signal?.aborted) throw nodeTimedOut();
    const saved = isLive(id, state) && !isBlocked() && (await known()).find(entry => entry.id === id)?.routes.some(route => same(route, winner.route));
    if (!saved) throw unavailable();
    return { connection: winner.result.connection, route: winner.route };
  }
  const moved = (id: string) => (error: Error): never => {
    if (failureCode(error) === 'server_mismatch') void probe(id, true);
    throw error;
  };
  const request: Host['request'] = (id, { headers, timeoutMs, signal: parent, ...rest }, { requireSecureRoute = false } = {}) => {
    const signal = nodeRequestSignal(timeoutMs, parent);
    async function send() {
      let selected = await selectedRoute(id);
      if (!selected && !signal?.aborted && !isBlocked() && (await known()).some(node => node.id === id && !refused(node))) {
        await demandRoute(id, signal ?? AbortSignal.timeout(deadline));
        selected = await selectedRoute(id);
      }
      if (signal?.aborted) throw nodeTimedOut();
      if (!selected) {
        const { errorCode, error } = states.get(id) ?? newState();
        throw new NodeError(errorCode ?? 'node_unreachable', error ?? noAnswer().message);
      }
      if (requireSecureRoute && !routeCarriesSecrets(selected.route)) throw new NodeError('insecure_route', INSECURE_FILE_ROUTE);
      const token = await registry.tokenOf(id);
      if (signal?.aborted) throw nodeTimedOut();
      if (!token) throw noToken();
      if (isBlocked()) throw new NodeError('enterprise_mode', 'The administrator turned off other machines');
      const method = rest.method ?? 'GET';
      const [path = ''] = rest.path.split('?');
      if (!routeCarriesSecrets(selected.route) && writesSecret(method, path)) selected = await secureRoute(id, token, signal);
      const denied = classifyNodeRoute(method, path);
      if (denied?.code === 'enterprise_mode') throw new NodeError('enterprise_mode', denied.message);
      const answer = await selected.connection.request({ ...rest, signal, headers: { ...headers, authorization: `Bearer ${token}` } }).catch(moved(id));
      if (answer.status === 401) void probe(id, true);
      return answer;
    }
    return signal ? withinDeadline(signal, send) : send();
  };

  async function confirmRoute(node: NodeRecord, signal: AbortSignal) {
    const state = states.get(node.id);
    const route = verifiedRoute(node, state);
    if (!state || !route || state.reach !== 'online' || isBlocked()) return null;
    const token = await registry.tokenOf(node.id);
    if (!token || signal.aborted) return null;
    const { connection, status } = await probeRoute(node, state, route, token, signal, true);
    if (!status || signal.aborted) return null;
    const report = await fetchReport(connection, token, null, signal);
    const latest = (await registry.list()).find(entry => entry.id === node.id);
    const unchanged = latest?.auto && latest.serverId === node.serverId && latest.clientId === node.clientId && verifiedRoute(latest, state);
    if (!report || !unchanged || signal.aborted || !isLive(node.id, state) || isBlocked() || verifiedRoute(node, state) !== route) return null;
    const { reach } = state;
    return reach === 'online' ? { reach, route: route.kind, status, projects: report.projects, checkedAt: now() } : null;
  }
  function want(id: string) {
    if (isBlocked()) return;
    const before = isWanted(id);
    stateOf(id).wantedAt = now();
    const node = cached(id);
    if (node && needsProbe(node)) void probe(id, true);
    if (!before) changed(id);
  }
  function acceptIcon(id: string, icon: NonNullable<Live['icon']>) {
    const state = states.get(id);
    if (!state?.status || state.status.icon === icon) return;
    const { serverId } = state.status;
    state.status = { ...state.status, icon };
    registry.update(id, entry => entry.last && entry.serverId === serverId ? { ...entry, last: { ...entry.last, icon } } : entry, true)
      .catch(() => logger.warn?.(`[nodes] could not cache the icon of machine ${id}`));
    changed(id, true);
  }
  function rereadProjects(id: string) {
    const state = states.get(id);
    if (state?.reach !== 'online' || rereads.has(id)) return;
    rereads.add(id);
    async function read(current: State) {
      await current.probing;
      await current.reading;
      rereads.delete(id);
      if (!isLive(id, current) || current.reach !== 'online') return;
      current.reportedAt = -Infinity;
      await probe(id, current.route === 'relay');
    }
    void read(state);
  }
  function liveOf(id: string) {
    const { reach, route, status, report, checkedAt } = states.get(id) ?? newState();
    return { reach, route, status, ...report, checkedAt };
  }
  return {
    link, request, want, isWanted, acceptIcon, rereadProjects, liveOf, known, isBlocked,
    async start() {
      for (const node of await registry.list()) void probe(node.id, node.routes.every(isRelay));
      if (!isBlocked()) link().catch(error => logger.warn?.(`[nodes] linking saved machines failed: ${failureCode(error) ?? 'error'}`));
    },
    async list(draft = false) {
      return (await registry.machines()).map(node => {
        const result = shown(node);
        if (!isHubLinked(node)) return result;
        const { checkedAt, probedAt } = states.get(node.id) ?? newState();
        if (draft && staleReport(checkedAt, now())) result.activity = activityOf(null);
        const due = draft ? now() - (probedAt ?? checkedAt ?? -Infinity) >= ONLINE_INTERVAL_MS - 100 : needsProbe(node);
        if (due && !isBlocked()) void probe(node.id, true);
        return result;
      });
    },
    async checkReach(id) {
      const state = stateOf(id);
      try {
        const online = await withinDeadline(AbortSignal.timeout(directProbe), () => probe(id, true));
        return online && isLive(id, state) && !isBlocked() && state.reach === 'online' && state.status !== null;
      } catch { return false; }
    },
    confirmDraft: (node, signal) => withinDeadline(signal, () => confirmRoute(node, signal)).catch(() => null),
    add: enroll => inOrder(async () => {
      if (isBlocked()) throw turnedOff();
      const { node, updated } = await save(await enrollment.enroll(enroll));
      linkFailures.delete(node.id);
      return { node: view(node), updated };
    }),
    async retry(id) {
      const node = (await registry.list()).find(entry => entry.id === id);
      if (!node) return null;
      const state = stateOf(id);
      state.reportedAt = -Infinity;
      state.wantedAt = now();
      if (now() - state.retryAt >= cooldown) for (const route of node.routes) if (route.kind === 'relay') relay.wake(route);
      await demandRoute(id, AbortSignal.timeout(deadline), true);
      changed(id, true);
      return view(node);
    },
    rename: (id, name) => update(id, node => ({ ...node, name: name.trim().slice(0, 80) || node.name })),
    setAuto: (id, auto) => update(id, node => ({ ...node, auto })),
    setAgents: (id, agents) => update(id, node => ({ ...node, agents })),
    extensionChatPermissions: async id => (await registry.list()).find(node => node.id === id)?.extensionChatPermissions ?? {},
    setExtensionChatPermission: (id, guest, decision) => registry.update(id, node => {
      const { [guest]: _previous, ...others } = node.extensionChatPermissions ?? {};
      return { ...node, extensionChatPermissions: decision ? { ...others, [guest]: decision } : others };
    }),
    remove: (id, { pendingOnly = false } = {}) => inOrder(async () => {
      if (isBlocked()) throw turnedOff();
      const node = (await registry.machines()).find(entry => entry.id === id);
      if (!node) return null;
      if (pendingOnly && (node.removal !== 'pending' || node.windows?.length)) return { removed: false, revoked: false };
      const token = await registry.tokenOf(id);
      const linked = isHubLinked(node);
      const revoked = linked && token ? await revoke(node, token) : !linked;
      if (pendingOnly && !revoked) return { removed: false, revoked };
      forget(id, node.routes);
      linkFailures.delete(id);
      await registry.remove(id);
      return { removed: true, revoked };
    }),
    close() {
      closed = true;
      for (const id of states.keys()) forget(id);
      relay.close();
    },
    isKnown: async id => (await known()).some(node => node.id === id),
    reachOf: id => states.get(id)?.reach ?? null,
    async openSocket(id, target) {
      const selected = await selectedRoute(id);
      if (!selected) throw noAnswer();
      const token = await registry.tokenOf(id);
      if (!token) throw noToken();
      return selected.connection.openSocket({ ...target, headers: { authorization: `Bearer ${token}` } }).catch(moved(id));
    },
    hostOf(id) {
      const state = states.get(id);
      const node = cached(id);
      const route = verifiedRoute(node, state);
      return state && node && route ? connectionFor(state, route, node.serverId).host : 'node';
    },
    async open(id) {
      want(id);
      if (['unreachable', 'checking'].includes(stateOf(id).reach)) await demandRoute(id, AbortSignal.timeout(deadline));
    },
    setControlConnected(id, connection) {
      const state = states.get(id);
      if (!state || state.controlled === connection) return;
      state.controlled = connection;
      if (!connection && state.route !== 'relay') schedule(id, 0);
    },
    acceptStatus(id, value) {
      const state = states.get(id);
      const status = statusSchema.safeParse(value).data;
      if (!status || state?.reach !== 'online' || status.serverId !== (cached(id)?.serverId ?? status.serverId)) return false;
      if (status.icon) acceptIcon(id, status.icon);
      state.status = status;
      state.checkedAt = now();
      return true;
    },
    keepRelayProjectsFresh(id) {
      const state = states.get(id);
      if (state?.route === 'relay' && isWanted(id) && now() - state.reportedAt >= minute) rereadProjects(id);
    },
    async demandStatus(id, ms) {
      const signal = AbortSignal.timeout(ms);
      async function ask() {
        await demandRoute(id, signal);
        await states.get(id)?.reading;
      }
      await withinDeadline(signal, ask).catch(() => undefined);
      return signal.aborted ? null : liveOf(id).status;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    tokenOf: id => registry.tokenOf(id),
    nameOf: async id => isBlocked() ? '' : (await known()).find(node => node.id === id)?.name ?? '',
  };
};
