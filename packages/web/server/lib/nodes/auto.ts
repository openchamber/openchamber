import { headroom, type Resources } from '../node-self/resources.js';
import type { NodeLiveStatus, NodeProjectEntry, NodeReach } from './host.js';
import type { NodeRecord, NodeRoute } from './registry.js';
import { staleReport } from './live-status.js';
import { nodeKeyOf } from './paths.js';

const ROUTE_ORDER = { local: 0, direct: 1, ssh: 2, forward: 2, relay: 3 } satisfies Record<NodeRoute['kind'] | 'local', number>;

type AutoCandidate = { running: number; health: ReturnType<typeof headroom> } & (
  | { kind: 'local' }
  | { kind: 'node'; node: NodeRecord; route: NodeRoute['kind']; folder: string; stale: boolean });

export interface PassedOver {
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
  local: (confirm?: boolean) => Promise<{ included: boolean; unavailableReason?: string; running: number; resources?: Resources | undefined; models: string[] | null }>;
  satelliteStateOf?: (nodeId: string, identity: string) => string | null;
  now?: () => number;
}

interface AutoConfirmation {
  id: string;
  directory: string;
  read: (node: NodeRecord) => Promise<AutoLive | null>;
}

export const refusesAgentsOf = (status: NodeLiveStatus | null, hub: string | null | undefined) => Boolean(hub && status?.agentsOff?.includes(hub));

const hasModel = (models: readonly string[] | null | undefined, model: string | null) => model === null || models == null || models.includes(model);

export async function autoCandidates(sources: Omit<AutoSources, 'askStatus'>, { identity, model, localName }: {
  identity: string | null; model: string | null; localName: string;
}, confirm?: AutoConfirmation) {
  let candidates: AutoCandidate[] = [];
  const passed: PassedOver[] = [];

  const judge = (node: NodeRecord, current: AutoLive, live = false): AutoCandidate | PassedOver => {
    if (!node.auto) return { name: node.name, reason: 'excluded from auto machine selection' };
    if (!identity) return { name: node.name, reason: 'this project has no git origin to find it by' };
    if (current.reach !== 'online' || current.route === null) return { name: node.name, reason: 'not reachable now' };
    const { status } = current;
    if (!status || !current.projects) return { name: node.name, reason: 'no current machine or project report' };
    const folders = current.projects.filter((project) => project.identity === identity);
    const [folder] = folders;
    if (!folder) return { name: node.name, reason: 'does not have this project' };
    const satellite = sources.satelliteStateOf?.(node.id, identity) ?? null;
    if (satellite !== null && satellite !== 'ready') return { name: node.name, reason: 'its copy of this project is not ready yet' };
    if (folders.length > 1) return { name: node.name, reason: 'has this project in several folders' };
    if (!hasModel(status.models, model) || (live && model && !status.models)) return { name: node.name, reason: `does not offer ${model}` };
    if (live && confirm?.id === node.id && nodeKeyOf(node.id, folder.directory) !== confirm.directory) {
      return { name: node.name, reason: 'the project folder changed' };
    }
    const health = headroom(status.resources);
    if (live && (status.resources?.diskFree == null || health.lowDisk)) return { name: node.name, reason: 'insufficient or unknown free disk space' };
    return { kind: 'node', node, running: status.running ?? status.slots.busy, health, route: current.route, folder: folder.directory,
      stale: staleReport(current.checkedAt, sources.now?.()) };
  };

  const [local, nodes] = await Promise.all([sources.local(Boolean(confirm)), sources.nodes()]);
  if (!local.included) passed.push({ name: localName, reason: local.unavailableReason ?? 'excluded from auto machine selection in Settings' });
  else if (!hasModel(local.models, model) || (confirm && model && !local.models)) passed.push({ name: localName, reason: `does not offer ${model}` });
  else if (confirm && (local.resources?.diskFree == null || headroom(local.resources).lowDisk)) passed.push({ name: localName, reason: 'insufficient or unknown free disk space' });
  else candidates.push({ kind: 'local', running: local.running, health: headroom(local.resources) });
  for (const verdict of nodes.map(node => judge(node, sources.liveOf(node.id)))) {
    if ('kind' in verdict) candidates.push(verdict);
    else passed.push(verdict);
  }

  if (candidates.some(c => c.kind === 'local' || !c.stale)) {
    candidates = candidates.filter(candidate => {
      if (candidate.kind === 'local' || !candidate.stale) return true;
      passed.push({ name: candidate.node.name, reason: 'the last report is too old' });
      return false;
    });
  }
  const routeRank = (candidate: AutoCandidate) => ROUTE_ORDER[candidate.kind === 'local' ? 'local' : candidate.route];
  candidates.sort((left, right) => left.health.tier - right.health.tier || right.health.score - left.health.score ||
    left.running - right.running || routeRank(left) - routeRank(right));
  if (confirm) {
    const preferred = candidates.findIndex(c => (c.kind === 'local' ? 'local' : c.node.id) === confirm.id);
    if (preferred > 0) candidates.unshift(...candidates.splice(preferred, 1));
    const checks = new Map<string, Promise<AutoLive | null>>();
    const check = (candidate?: AutoCandidate) => {
      if (candidate?.kind !== 'node') return null;
      const { node } = candidate;
      const read = checks.get(node.id) ?? confirm.read(node);
      checks.set(node.id, read);
      return read;
    };
    while (candidates[0]?.kind === 'node') {
      const { node } = candidates[0];
      const preferredCheck = check(candidates[0]);
      void check(candidates[1]);
      const live = await preferredCheck;
      const result = live ? judge(node, live, true) : { name: node.name, reason: 'did not confirm availability in time' };
      if ('kind' in result) {
        candidates[0] = result;
        break;
      }
      passed.push(result);
      candidates.shift();
    }
  }
  const [first, next] = candidates;
  const reason = !first ? null : first.health.tier === 3 || candidates.every(c => c.health.tier >= 2) ? 'pressure'
    : !next ? 'only' : first.health.unknown ? 'unknown'
    : first.health.score === next.health.score && first.running < next.running ? 'fewer' : 'headroom';
  return { candidates, passed, reason };
}

export async function draftChoice(sources: Omit<AutoSources, 'askStatus'>, project: string,
  query: Parameters<typeof autoCandidates>[1], confirm?: AutoConfirmation) {
  const { candidates: [first], reason, passed } = await autoCandidates(sources, query, confirm);
  if (!first) return { target: null, passed };
  if (first.kind === 'local') return { target: { kind: 'local' as const }, directory: project, reason, passed };
  return { target: { kind: 'node' as const, nodeId: first.node.id, name: first.node.name },
    directory: nodeKeyOf(first.node.id, first.folder), reason, passed };
}
