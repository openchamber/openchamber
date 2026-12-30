import type { NodeLiveStatus, NodeProjectEntry, NodeReach } from './host.js';
import type { NodeRecord, NodeRoute } from './registry.js';

const AUTO_STATUS_MAX_AGE_MS = 10_000;
const AUTO_STATUS_ASK_MS = 5_000;

const ROUTE_ORDER = { local: 0, direct: 1, ssh: 2, forward: 2, relay: 3 } satisfies Record<NodeRoute['kind'] | 'local', number>;

type AutoCandidate =
  | { kind: 'local'; free: number }
  | { kind: 'node'; node: NodeRecord; free: number; route: NodeRoute['kind'] };

interface PassedOver {
  name: string;
  reason: string;
}

export interface AutoLive {
  reach: NodeReach;
  route: NodeRoute['kind'] | null;
  status: NodeLiveStatus | null;
  projects: NodeProjectEntry[] | null;
  checkedAt: number | null;
}

export interface AutoSources {
  nodes: () => Promise<NodeRecord[]>;
  liveOf: (nodeId: string) => AutoLive;
  askStatus: (nodeId: string, timeoutMs: number) => Promise<NodeLiveStatus | null>;
  local: () => Promise<{ included: boolean; free: number; total: number; models: string[] | null }>;
  satelliteStateOf?: (nodeId: string, identity: string) => string | null;
  agentsOf?: () => Promise<string | null>;
  now?: () => number;
}

export const refusesAgentsOf = (status: NodeLiveStatus | null, hub: string | null | undefined) => Boolean(hub && status?.agentsOff?.includes(hub));

const hasModel = (models: readonly string[] | null | undefined, model: string | null) => model === null || models == null || models.includes(model);

export async function autoCandidates(sources: AutoSources, { identity, model, localName, caller, requiredCapability }: {
  identity: string | null; model: string | null; localName: string; caller: 'agent' | 'person'; requiredCapability?: string | undefined;
}) {
  const now = sources.now ?? Date.now;
  const hub = await sources.agentsOf?.();
  const candidates: AutoCandidate[] = [];
  const passed: PassedOver[] = [];

  const judge = async (node: NodeRecord): Promise<AutoCandidate | PassedOver> => {
    if (!node.auto) return { name: node.name, reason: 'excluded from auto machine selection' };
    if (!identity) return { name: node.name, reason: 'this project has no git origin to find it by' };
    const live = sources.liveOf(node.id);
    const online = live.reach === 'online' && live.route !== null;
    if (!online && (live.reach === 'refused' || live.reach === 'needs_update' || !node.routes.some((route) => route.kind === 'relay'))) {
      return { name: node.name, reason: 'not reachable now' };
    }
    const fresh = !requiredCapability && live.projects && live.status && live.checkedAt !== null && now() - live.checkedAt < AUTO_STATUS_MAX_AGE_MS ? live.status : null;
    const status = fresh ?? await sources.askStatus(node.id, AUTO_STATUS_ASK_MS).catch(() => null);
    if (!status) return { name: node.name, reason: `did not answer within ${AUTO_STATUS_ASK_MS / 1000} seconds` };
    if (refusesAgentsOf(status, hub)) return { name: node.name, reason: 'its owner turned off agents from this computer' };
    if (requiredCapability && !status.capabilities.includes(requiredCapability)) return { name: node.name, reason: 'update OpenChamber on this machine to run Squad tasks' };
    const current = sources.liveOf(node.id);
    if (current.reach !== 'online' || current.route === null) return { name: node.name, reason: 'not reachable now' };
    const folders = (current.projects ?? []).filter((project) => project.identity === identity);
    if (folders.length === 0) return { name: node.name, reason: 'does not have this project' };
    const satellite = sources.satelliteStateOf?.(node.id, identity) ?? null;
    if (satellite !== null && satellite !== 'ready') return { name: node.name, reason: 'its copy of this project is not ready yet' };
    if (folders.length > 1) return { name: node.name, reason: 'has this project in several folders' };
    if (!hasModel(status.models, model)) return { name: node.name, reason: `does not offer ${model}` };
    if (status.slots.free <= 0) return { name: node.name, reason: `all ${status.slots.total} slots are taken` };
    return { kind: 'node', node, free: status.slots.free, route: current.route };
  };

  const [local, remote] = await Promise.all([sources.local(), sources.nodes().then((nodes) => Promise.all(nodes.filter((node) => caller === 'person' || node.agents).map(judge)))]);
  if (!local.included) passed.push({ name: localName, reason: 'excluded from auto machine selection in Settings' });
  else if (!hasModel(local.models, model)) passed.push({ name: localName, reason: `does not offer ${model}` });
  else if (local.free <= 0) passed.push({ name: localName, reason: `all ${local.total} slots are taken` });
  else candidates.push({ kind: 'local', free: local.free });
  for (const verdict of remote) {
    if ('kind' in verdict) candidates.push(verdict);
    else passed.push(verdict);
  }

  const routeRank = (candidate: AutoCandidate) => ROUTE_ORDER[candidate.kind === 'local' ? 'local' : candidate.route];
  candidates.sort((left, right) => right.free - left.free || routeRank(left) - routeRank(right));
  return { candidates, passed };
}

export const passedOverText = (passed: readonly PassedOver[]) => passed.map(({ name, reason }) => `${name}: ${reason}`).join('; ');
