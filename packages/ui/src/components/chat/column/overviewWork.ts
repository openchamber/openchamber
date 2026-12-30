import type { BoardRow, LeadBoard } from '@/hooks/useLeadBoard';
import type { NeedsYou } from '@/hooks/useNeedsYou';
import type { useI18n } from '@/lib/i18n';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { nodeIdOfLocation } from '@/lib/locations/location';
import type { SubagentRow } from '../work-status/useSubagentRows';
import { isFinished, squadTitle, type Squad } from './squadLabels';

export type BoardNeeds = Pick<NeedsYou, 'count' | 'asks' | 'runs' | 'runsFailed' | 'runsOff' | 'reloadRuns'> & Partial<Pick<NeedsYou, 'openQuestions'>>;

export function askingSessions(needs: BoardNeeds) {
  return [...needs.asks, ...needs.openQuestions ?? []].flatMap(({ sessionId }) => sessionId ? [sessionId] : []);
}

function visibleBoard(board: LeadBoard, needs: BoardNeeds) {
  const asking = new Set(askingSessions(needs));
  const runs = new Set(needs.runs.map(run => run.runId));
  const sections = { ...board.sections };
  const stuckTasks = { ...board.stuckTasks };
  const waitingTasks = (board.waitingTasks ?? []).filter(task => asking.has(task.sessionId));
  const resumed: BoardRow[] = [];
  const silent: BoardRow[] = [];
  for (const name of ['stuck', 'agents', 'finished', 'runs'] as const) {
    const section = sections[name];
    if (!section) continue;
    const items = section.items.filter(row => {
      const { sessionId, task, state, cause } = row;
      const waiting = row.kind === 'run' ? runs.has(row.id) : sessionId && asking.has(sessionId) && (!task || state === 'working' || state === 'needs decision');
      const lead = name === 'stuck' && state === 'needs decision' && cause?.code !== 'correctionLimit' && !board.waitingTasks;
      if (!waiting && !lead) {
        if (name !== 'agents' || cause?.code !== 'machineSilent') return true;
        silent.push(row);
      }
      if (task && name === 'stuck') {
        stuckTasks[task.poolId] = Math.max(0, (stuckTasks[task.poolId] ?? 0) - 1);
        if (sessionId && waiting) waitingTasks.push({ sessionId, poolId: task.poolId, running: state === 'working' });
      } else if (lead && !waiting) resumed.push(row);
      return false;
    });
    if (items.length !== section.items.length) sections[name] = { ...section, items, total: section.total - section.items.length + items.length };
  }
  const add = (name: 'agents' | 'stuck', rows: BoardRow[]) => {
    if (!rows.length) return;
    const section = sections[name];
    sections[name] = { ...section, items: [...section.items, ...rows].sort((a, b) => (b.since ?? 0) - (a.since ?? 0)), total: section.total + rows.length };
  };
  add('agents', resumed);
  add('stuck', silent);
  if (!sections.runs) {
    const finished = sections.finished;
    const items = finished.items.filter(row => row.kind === 'run');
    if (items.length) {
      sections.runs = { items, total: items.length, more: false };
      sections.finished = { ...finished, items: finished.items.filter(row => row.kind !== 'run'), total: finished.total - items.length };
    }
  }
  return { ...board, sections, stuckTasks, waitingTasks };
}

function withChildren(data: ReturnType<typeof visibleBoard> | undefined, children: SubagentRow[], needs: BoardNeeds, t: ReturnType<typeof useI18n>['t']) {
  const empty = { items: [], more: false, total: 0 };
  const sections = { ...data?.sections, agents: data?.sections.agents ?? empty, finished: data?.sections.finished ?? empty, stuck: data?.sections.stuck ?? empty };
  const seen = new Set(askingSessions(needs));
  for (const section of Object.values(sections)) {
    for (const row of section?.items ?? []) if (row.sessionId) seen.add(row.sessionId);
  }
  const agents: BoardRow[] = [];
  const finished: BoardRow[] = [];
  const stuck: BoardRow[] = [];
  for (const { child, busy, failed, done, waitingOnBackground } of children) {
    if (seen.has(child.id) || (data && !data.unread.includes('sessions') && isOperatorChildSession(child))) continue;
    seen.add(child.id);
    const ended = done || failed;
    const rows = failed ? stuck : done ? finished : agents;
    rows.push({
      kind: 'session', id: child.id, sessionId: child.id, nodeId: nodeIdOfLocation(child.directory), task: null,
      title: child.title?.trim() || t('chat.workStatus.subagent.untitled'),
      since: ended ? child.time.idle ?? child.time.updated : child.time.created,
      state: failed ? 'failed' : done ? 'done' : busy ? 'working' : 'planned',
      cause: failed ? { code: 'failed' } : waitingOnBackground || !busy && !ended ? { code: 'waits' } : null,
    });
  }
  for (const [name, rows] of [['agents', agents], ['finished', finished], ['stuck', stuck]] as const) {
    if (!rows.length) continue;
    const section = sections[name];
    const items = [...section.items, ...rows].sort((a, b) => (b.since ?? 0) - (a.since ?? 0));
    sections[name] = { ...section, items, total: section.total + rows.length };
  }
  return sections;
}

export function overviewWork(pools: Squad[], read: LeadBoard | undefined, needs: BoardNeeds, t: ReturnType<typeof useI18n>['t'], children: SubagentRow[] = []) {
  const data = read && visibleBoard(read, needs);
  const sections = withChildren(data, children, needs, t);
  const names = new Map(pools.map(pool => [pool.poolId, squadTitle(pool, t)]));
  const origins = new Map<string, string>();
  const waiting = new Map<string, number>();
  const held = new Map<string, number>();
  for (const { poolId, sessionId, running } of data?.waitingTasks ?? []) {
    const title = names.get(poolId);
    if (title) origins.set(sessionId, title);
    waiting.set(poolId, (waiting.get(poolId) ?? 0) + 1);
    if (running) held.set(poolId, (held.get(poolId) ?? 0) + 1);
  }
  const problem = (pool: Squad) => isFinished(pool)
    ? Boolean(pool.issues || pool.outcome === 'fail' || pool.state === 'stopped' || pool.done < pool.total)
    : Boolean(data?.stuckTasks[pool.poolId]);
  const recent = (pool: Squad) => pool.closedAt ?? pool.updatedAt ?? 0;
  const order = (a: Squad, b: Squad) => Number(problem(b)) - Number(problem(a)) || recent(b) - recent(a);
  const open = pools.filter(pool => !isFinished(pool)).sort(order);
  const past = pools.filter(isFinished).sort(order);
  const current: (Squad | BoardRow)[] = [...open, ...sections.agents.items];
  const rank = (item: Squad | BoardRow) => 'poolId' in item && problem(item);
  const at = (item: Squad | BoardRow) => 'poolId' in item ? recent(item) : item.since ?? 0;
  current.sort((a, b) => Number(rank(b)) - Number(rank(a)) || at(b) - at(a));
  const count = open.length + sections.agents.total;
  return { data, sections, names, origins, waiting, held, problem, open, past, current, count };
}

export type OverviewWork = ReturnType<typeof overviewWork>;

export function squadProgress(pool: Squad, work: OverviewWork, { t, locale }: Pick<ReturnType<typeof useI18n>, 't' | 'locale'>) {
  const { poolId, done, total, running, state } = pool;
  const finished = isFinished(pool);
  const stuck = finished ? 0 : work.data?.stuckTasks[poolId] ?? 0;
  const asking = work.waiting.get(poolId) ?? 0;
  const working = Math.max(0, running - (work.held.get(poolId) ?? 0));
  const activity = finished ? state === 'stopped' ? t('multirun.overview.status.stopped') : ''
    : state === 'paused' ? t('chat.goal.status.paused') : working || pool.queued ? t('chat.leadDigest.summary.working', { count: working }) : '';
  const queue = !finished && pool.queued ? t('chat.activity.queue', { count: pool.queued }) : '';
  const answer = asking ? t(asking === 1 ? 'lead.board.wait' : 'lead.board.waits', { count: asking.toLocaleString(locale) }) : '';
  const issues = finished && pool.issues ? t('lead.board.issues', { count: pool.issues.toLocaleString(locale) }) : undefined;
  const note = [t('lead.squad.progress', { done, total }), activity, queue, answer].filter(Boolean).join(' · ');
  const warning = stuck ? t('lead.board.stuckCount', { count: stuck.toLocaleString(locale) }) : issues;
  return { note, warning, asking, working, finished };
}
