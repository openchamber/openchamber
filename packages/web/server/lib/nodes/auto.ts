import { headroom, type Resources } from '../node-self/resources.js';
import type { NodeLiveStatus, NodeProjectEntry, NodeReach } from './host.js';
import type { NodeRecord, NodeRoute } from './registry.js';

const AUTO_STATUS_MAX_AGE_MS = 10_000;
const AUTO_STATUS_ASK_MS = 5_000;

const ROUTE_ORDER = { local: 0, direct: 1, ssh: 2, forward: 2, relay: 3 } satisfies Record<NodeRoute['kind'] | 'local', number>;

type AutoCandidate = { running: number; health: ReturnType<typeof headroom> } & (
  | { kind: 'local' }
  | { kind: 'node'; node: NodeRecord; route: NodeRoute['kind'] });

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
  local: () => Promise<{ included: boolean; running: number; resources?: Resources | undefined; models: string[] | null }>;
  satelliteStateOf?: (nodeId: string, identity: string) => string | null;
  now?: () => number;
}

export const refusesAgentsOf = (status: NodeLiveStatus | null, hub: string | null | undefined) => Boolean(hub && status?.agentsOff?.includes(hub));

const hasModel = (models: readonly string[] | null | undefined, model: string | null) => model === null || models == null || models.includes(model);

export async function autoCandidates(sources: AutoSources, { identity, model, localName }: {
  identity: string | null; model: string | null; localName: string;
}) {
  const now = sources.now ?? Date.now;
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
    const fresh = live.projects && live.status && live.checkedAt !== null && now() - live.checkedAt < AUTO_STATUS_MAX_AGE_MS ? live.status : null;
    const status = fresh ?? await sources.askStatus(node.id, AUTO_STATUS_ASK_MS).catch(() => null);
    if (!status) return { name: node.name, reason: `did not answer within ${AUTO_STATUS_ASK_MS / 1000} seconds` };
    const current = sources.liveOf(node.id);
    if (current.reach !== 'online' || current.route === null) return { name: node.name, reason: 'not reachable now' };
    const folders = (current.projects ?? []).filter((project) => project.identity === identity);
    if (folders.length === 0) return { name: node.name, reason: 'does not have this project' };
    const satellite = sources.satelliteStateOf?.(node.id, identity) ?? null;
    if (satellite !== null && satellite !== 'ready') return { name: node.name, reason: 'its copy of this project is not ready yet' };
    if (folders.length > 1) return { name: node.name, reason: 'has this project in several folders' };
    if (!hasModel(status.models, model)) return { name: node.name, reason: `does not offer ${model}` };
    return { kind: 'node', node, running: status.running ?? status.slots.busy, health: headroom(status.resources), route: current.route };
  };

  const [local, remote] = await Promise.all([sources.local(), sources.nodes().then((nodes) => Promise.all(nodes.map(judge)))]);
  if (!local.included) passed.push({ name: localName, reason: 'excluded from auto machine selection in Settings' });
  else if (!hasModel(local.models, model)) passed.push({ name: localName, reason: `does not offer ${model}` });
  else candidates.push({ kind: 'local', running: local.running, health: headroom(local.resources) });
  for (const verdict of remote) {
    if ('kind' in verdict) candidates.push(verdict);
    else passed.push(verdict);
  }

  const routeRank = (candidate: AutoCandidate) => ROUTE_ORDER[candidate.kind === 'local' ? 'local' : candidate.route];
  candidates.sort((left, right) => left.health.tier - right.health.tier || right.health.score - left.health.score ||
    left.running - right.running || routeRank(left) - routeRank(right));
  const [first, next] = candidates;
  const reason = !first ? null : first.health.tier === 3 || candidates.every(c => c.health.tier >= 2) ? 'pressure'
    : !next ? 'only' : first.health.unknown ? 'unknown'
    : first.health.score === next.health.score && first.running < next.running ? 'fewer' : 'headroom';
  return { candidates, passed, reason };
}
