import type { Item, Pool } from '../pools/contracts.js';
import type { Blocker } from '../pools/queue.js';
import type { poolStatus } from '../pools/status.js';
import { shownId } from '../pools/names.js';
import { minutesBetween, oneLine, type BoardItem, type Placed } from './contracts.js';

export interface Squad {
  pool: Pool;
  status: ReturnType<typeof poolStatus>;
}
type TaskStatus = Squad['status']['tasks'][number];

const WHY_SHOWN = 240;
const CLOSE = 'squad.resolve with decision "close"';

const blockerText = (blocker: Blocker) => {
  switch (blocker.reason) {
    case 'paused': return 'its squad is paused';
    case 'squad-limit': return `no free slot, ${blocker.running} of ${blocker.limit} taken`;
    case 'role-limit': return `no free slot for role ${blocker.role}, ${blocker.running} of ${blocker.limit} taken`;
    case 'worker': return `worker ${blocker.worker} is on ${blocker.key}`;
    case 'dependency': return `${blocker.key} (${blocker.state})`;
    case 'resource': return `${blocker.name} is held by ${blocker.key ? `${blocker.squadId}/${blocker.key}` : blocker.squadId}`;
  }
};

const queued = ({ waitingFor = [], queuedAt }: TaskStatus): Placed => {
  const since = queuedAt ?? null;
  const dependencies = waitingFor.filter(({ reason }) => reason === 'dependency');
  if (dependencies.length) return { state: 'planned', since, why: `waits for ${dependencies.map(blockerText).join(', ')}` };
  return { state: 'ready', since, free: waitingFor.every(({ reason }) => reason === 'resource'), why: waitingFor.length ? waitingFor.map(blockerText).join('; ') : 'starts as soon as the scheduler takes it' };
};

const waitText = ({ updates = [], waitSince }: NonNullable<Item['attempt']>, now: number) => {
  const update = updates.at(-1);
  if (update?.state !== 'waiting') return null;
  const first = updates[updates.findLastIndex(({ state }) => state !== 'waiting') + 1]?.minutes;
  const age = waitSince === undefined ? '' : `, ${minutesBetween(waitSince, now)} min so far`;
  return `waits: ${oneLine(update.summary, 140)}${age}, ${first === undefined ? 'no estimate given' : `first estimate ${first} min`}`;
};

const running = (attempt: NonNullable<Item['attempt']>, now: number): Placed => {
  const since = attempt.claimedAt ?? null;
  const progress = attempt.progressAt ?? attempt.claimedAt ?? 0;
  const wait = waitText(attempt, now);
  if (attempt.resolution) return { state: 'working', since, why: `being stopped: ${oneLine(attempt.resolution.reason, 140)}` };
  if (attempt.stallAt !== undefined && attempt.stallAt >= progress) {
    return { state: 'working', since, stuck: true, why: `no sign of work for ${minutesBetween(progress, now)} min${wait ? `; it ${wait}` : ''}` };
  }
  const update = attempt.updates?.at(-1);
  return { state: 'working', since, why: wait ?? (update ? oneLine(update.summary, 160) : null) };
};

const blocked = ({ history, question, finishedAt, overBudget }: Item): Placed => {
  const report = history?.at(-1)?.report;
  const asks = overBudget !== undefined || Boolean(report?.question) || report?.state === 'needs-decision' || report?.outcome === 'blocked';
  return { state: asks ? 'needs decision' : 'stopped', since: finishedAt ?? null, why: question ? oneLine(question, WHY_SHOWN) : null, settledBy: `squad.answer or ${CLOSE}` };
};

const finished = (pool: Pool, item: Item): Placed => {
  const { finishedAt = null, summary, outcome, question, escalated, accepted } = item;
  if (accepted) return { state: 'landed', since: finishedAt, why: null };
  if (pool.state === 'stopped') return { state: 'dropped', since: finishedAt, why: 'its squad was stopped' };
  if (pool.closedAt !== undefined) return { state: 'landed', since: finishedAt, why: 'its squad was closed' };
  const verdict = outcome && outcome !== 'pass' ? `ended as ${outcome}: ` : '';
  const why = summary ? `${verdict}${oneLine(summary, WHY_SHOWN)}` : verdict || null;
  const checks = pool.tasks.filter((task) => task.verifies === item.key && task.state !== 'cancelled' && !task.accepted);
  const open = checks.find(({ state }) => state !== 'done');
  if (open) return { state: 'working', since: finishedAt, why: `done, its check ${open.key} is ${open.state}` };
  if (outcome === 'pass') {
    const [check] = checks;
    if (check) return { state: 'planned', since: finishedAt, why: `passed, its check ${check.key} ended as ${check.outcome ?? 'no verdict'} and is yours to settle` };
    return { state: 'submitted', since: finishedAt, why: `passed, waits for your acceptance: ${why ?? ''}`, owed: 'work', settledBy: 'squad.accept or squad.rework' };
  }
  if (question) {
    return { state: 'needs decision', since: finishedAt, why: `${escalated ? 'correction limit reached; ' : 'work after it is held; '}${why ?? ''}`, settledBy: escalated ? 'squad.resolve' : `squad.rework or ${CLOSE}` };
  }
  return { state: 'submitted', since: finishedAt, why, owed: outcome === 'fail' ? 'verdict' : outcome ? 'work' : undefined };
};

const place = (pool: Pool, item: Item, status: TaskStatus, now: number): Placed => {
  if (item.state === 'queued') return queued(status);
  if (item.state === 'running' && item.attempt) return running(item.attempt, now);
  if (item.state === 'blocked') return pool.state === 'stopped' ? { state: 'dropped', since: item.finishedAt ?? null, why: 'its squad was stopped' } : blocked(item);
  if (item.state === 'cancelled') return { state: 'dropped', since: item.finishedAt ?? null, why: item.reason ? oneLine(item.reason, WHY_SHOWN) : null };
  return finished(pool, item);
};

export const taskId = (pool: Pool, key: string) => `${shownId(pool.poolId)}/${key}`;

export const squadItems = ({ pool, status }: Squad, now: number): BoardItem[] => {
  const statuses = new Map(status.tasks.map((task) => [task.key, task]));
  return pool.tasks.flatMap((item) => {
    const task = statuses.get(item.key);
    if (!task) return [];
    const { stuck = false, ...placed } = place(pool, item, task, now);
    const known = !task.spent.missing || task.spent.tokens > 0;
    return [{
      id: taskId(pool, item.key), kind: 'task' as const, title: oneLine(item.title ?? item.key, 100),
      outcome: oneLine(item.acceptance ?? item.title ?? item.brief, WHY_SHOWN), ...placed, stuck,
      worker: (task.worker === 'fresh' ? null : task.worker) ?? task.sessionId ?? null, machine: task.machine ?? null, attempts: item.attempts,
      tokens: known ? task.spent.tokens : null, cost: known ? task.spent.cost : null,
      resultAt: item.finishedAt ?? null, sessionId: task.sessionId ?? item.history?.at(-1)?.sessionId ?? null,
    }];
  });
};

export const followUpsOf = (pool: Pool) => pool.tasks.flatMap(({ followUp, state }) =>
  (followUp && state !== 'cancelled' ? [`${shownId(followUp.squadId)}/${followUp.key}@${followUp.attempt}`] : []));
