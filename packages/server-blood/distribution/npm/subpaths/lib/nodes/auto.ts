import { binding } from '../../native.js';
import { headroom } from '../node-self/resources.js';
import { staleReport } from './live-status.js';
import { nodeKeyOf } from './paths.js';
import type * as API from '../../../contracts/lib/nodes/auto.js';
export type { AutoLive, AutoSources, PassedOver } from '../../../contracts/lib/nodes/auto.js';

type Options = Parameters<typeof API.autoCandidates>[1];
type Result = Awaited<ReturnType<typeof API.autoCandidates>>;
type Candidate = Result['candidates'][number];
type Verdict = Candidate | Result['passed'][number];
type Machine = Awaited<ReturnType<API.AutoSources['nodes']>>[number];
type Status = API.AutoLive['status'] | Awaited<ReturnType<API.AutoSources['local']>>;
const select = binding<(name: string, node: Machine | null, status: Status, options: Options,
  hub: string | null | undefined, sources: API.AutoSources) => Verdict>('spaces.autoTarget');
export const refusesAgentsOf = binding<typeof API.refusesAgentsOf>('spaces.refusesAgents');
export const passedOverText = binding<typeof API.passedOverText>('spaces.passedOver');
const ranks = { direct: 1, ssh: 2, forward: 2, relay: 3 };
const rank = (item: Candidate) => item.kind === 'local' ? 0 : ranks[item.route];
async function slotCandidates(sources: API.AutoSources, options: Options) {
  const { identity, caller, requiredCapability, localName } = options;
  const clock = sources.now ?? Date.now;
  const hub = await sources.agentsOf?.();
  async function ask(node: Machine): Promise<Verdict> {
    const { name, id } = node;
    if (!node.auto) return { name, reason: 'excluded from auto machine selection' };
    if (!identity) return { name, reason: 'this project has no git origin to find it by' };
    const live = sources.liveOf(id);
    if ((live.reach !== 'online' || live.route === null) && (live.reach === 'refused' || live.reach === 'needs_update' ||
        !node.routes.some(route => route.kind === 'relay'))) return { name, reason: 'not reachable now' };
    const cached = !requiredCapability && live.projects && live.status && live.checkedAt !== null &&
      clock() - live.checkedAt < 10000;
    const status = cached ? live.status : await sources.askStatus(id, 5000).catch(() => null);
    return select(name, node, status, options, hub, sources);
  }
  const [local, remote] = await Promise.all([
    sources.local(),
    sources.nodes().then(nodes => Promise.all(nodes.filter(node => caller === 'person' || node.agents).map(ask))),
  ]);
  const result: Result = { candidates: [], passed: [] };
  for (const item of [select(localName, null, local, options, hub, sources), ...remote]) {
    if ('kind' in item) result.candidates.push(item);
    else result.passed.push(item);
  }
  result.candidates.sort((a, b) => b.free - a.free || rank(a) - rank(b));
  return result;
}

type Draft = Parameters<typeof API.draftChoice>;
type DraftSource = Draft[0];
type Query = Draft[2];
type Confirm = Draft[3];
type Reason = Exclude<Awaited<ReturnType<typeof API.draftChoice>>, { target: null }>['reason'];
type Choice = { running: number; health: ReturnType<typeof headroom> } & ({ kind: 'local' } |
  { kind: 'node'; node: Machine; route: keyof typeof ranks; folder: string; stale: boolean });
type Ranking = { candidates: Choice[]; passed: API.PassedOver[]; reason: Reason };
const missingDisk = 'insufficient or unknown free disk space';
const routeRank = (item: Choice) => item.kind === 'local' ? 0 : ranks[item.route];
function reasonFor(items: Choice[]): Reason {
  const [a, b] = items;
  if (!a) return null;
  if (a.health.tier === 3 || items.every(item => item.health.tier >= 2)) return 'pressure';
  if (!b) return 'only';
  if (a.health.unknown) return 'unknown';
  return a.health.score === b.health.score && a.running < b.running ? 'fewer' : 'headroom';
}
async function resourceCandidates(sources: DraftSource, query: Query, confirm?: Confirm): Promise<Ranking> {
  const { identity, model, localName } = query;
  const passed: API.PassedOver[] = [];
  const items: Choice[] = [];
  const unsupported = (models: string[] | null | undefined, live: boolean) =>
    model !== null && (models ? !models.includes(model) : live && Boolean(model));
  function judge(node: Machine, report: API.AutoLive, live: boolean): Choice | API.PassedOver {
    const reject = (reason: string) => ({ name: node.name, reason });
    if (!node.auto) return reject('excluded from auto machine selection');
    if (!identity) return reject('this project has no git origin to find it by');
    const { route, status, projects, reach, checkedAt } = report;
    if (reach !== 'online' || route === null) return reject('not reachable now');
    if (!status || !projects) return reject('no current machine or project report');
    const matches = projects.filter(entry => entry.identity === identity);
    const first = matches[0];
    if (!first) return reject('does not have this project');
    const state = sources.satelliteStateOf?.(node.id, identity);
    if (state != null && state !== 'ready') return reject('its copy of this project is not ready yet');
    if (matches.length > 1) return reject('has this project in several folders');
    if (unsupported(status.models, live)) return reject(`does not offer ${model}`);
    if (live && confirm?.id === node.id && nodeKeyOf(node.id, first.directory) !== confirm.directory) {
      return reject('the project folder changed');
    }
    const health = headroom(status.resources);
    if (live && (status.resources?.diskFree == null || health.lowDisk)) return reject(missingDisk);
    return { kind: 'node', node, running: status.running ?? status.slots.busy, health, route,
      folder: first.directory, stale: staleReport(checkedAt, sources.now?.()) };
  }
  const [local, nodes] = await Promise.all([sources.local(Boolean(confirm)), sources.nodes()]);
  if (!local.included) passed.push({ name: localName, reason: local.unavailableReason ?? 'excluded from auto machine selection in Settings' });
  else if (unsupported(local.models, Boolean(confirm))) passed.push({ name: localName, reason: `does not offer ${model}` });
  else {
    const health = headroom(local.resources);
    if (confirm && (local.resources?.diskFree == null || health.lowDisk)) passed.push({ name: localName, reason: missingDisk });
    else items.push({ kind: 'local', running: local.running, health });
  }
  for (const node of nodes) {
    const verdict = judge(node, sources.liveOf(node.id), false);
    if ('kind' in verdict) items.push(verdict);
    else passed.push(verdict);
  }
  const fresh = items.some(item => item.kind === 'local' || !item.stale);
  const candidates = items.filter(item => {
    if (!fresh || item.kind === 'local' || !item.stale) return true;
    passed.push({ name: item.node.name, reason: 'the last report is too old' });
    return false;
  });
  candidates.sort((a, b) => a.health.tier - b.health.tier || b.health.score - a.health.score ||
    a.running - b.running || routeRank(a) - routeRank(b));
  if (confirm) {
    const index = candidates.findIndex(item => (item.kind === 'local' ? 'local' : item.node.id) === confirm.id);
    if (index > 0) candidates.unshift(...candidates.splice(index, 1));
    const checks = new Map<string, Promise<API.AutoLive | null>>();
    const check = (node: Machine) => {
      const read = checks.get(node.id) ?? confirm.read(node);
      checks.set(node.id, read);
      return read;
    };
    while (candidates[0]?.kind === 'node') {
      const { node } = candidates[0];
      const current = check(node);
      const next = candidates[1];
      if (next?.kind === 'node') void check(next.node);
      const report = await current;
      const verdict = report ? judge(node, report, true) : { name: node.name, reason: 'did not confirm availability in time' };
      if ('kind' in verdict) { candidates[0] = verdict; break; }
      passed.push(verdict);
      candidates.shift();
    }
  }
  return { candidates, passed, reason: reasonFor(candidates) };
}
type Calls = [DraftSource, Query, Confirm?] | [API.AutoSources, Options];
function legacy(args: Calls): args is [API.AutoSources, Options] { return 'caller' in args[1]; }
export function autoCandidates(sources: DraftSource, query: Query, confirm?: Confirm): Promise<Ranking>;
export function autoCandidates(sources: API.AutoSources, query: Options): Promise<Result>;
export function autoCandidates(sources: Calls[0], query: Calls[1], ...rest: [Confirm?]) {
  // SAFETY: the overloads accept only the pairs listed in Calls.
  const args = [sources, query, ...rest] as Calls;
  return legacy(args) ? slotCandidates(...args) : resourceCandidates(...args);
}
export const draftChoice: typeof API.draftChoice = async (sources, project, query, confirm) => {
  const { candidates: [first], passed, reason } = await resourceCandidates(sources, query, confirm);
  if (!first) return { target: null, passed };
  if (first.kind === 'local') return { target: { kind: 'local' }, directory: project, reason, passed };
  const { id: nodeId, name } = first.node;
  return { target: { kind: 'node', nodeId, name }, directory: nodeKeyOf(nodeId, first.folder), reason, passed };
};
