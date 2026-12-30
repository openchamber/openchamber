import type { Item, Pool } from '../pools/contracts.js';
import type { Blocker } from '../pools/queue.js';
import type { poolStatus } from '../pools/status.js';
import { shownId } from '../pools/names.js';
import { composeResult, unitStatus } from '../pools/unit-result.js';
import { members, resultText } from '../pools/coordinator.js';
import { minutesBetween, oneLine, waitingFor, type BoardItem, type Cause, type Placed } from './contracts.js';

export interface Squad {
  pool: Pool;
  status: ReturnType<typeof poolStatus>;
}

export function squadItem({ pool, status }: Squad): BoardItem {
  const { pace, why, tokens, cost } = unitStatus(pool, status);
  const result = pool.result ?? composeResult(pool);
  const stalled = pool.tasks.find(t => t.attempt?.providerStall);
  const state = pool.state === 'stopped' ? 'stopped' : why && !pool.requests ? 'needs decision' : result ? 'submitted' : why ? 'needs decision' : 'working';
  return {
    id: shownId(pool.poolId), kind: 'squad', title: oneLine(pool.title ?? pool.goal, 100), outcome: pool.goal,
    state: stalled && state === 'working' ? 'stopped' : state, stuck: Boolean(stalled), since: stalled?.attempt?.providerStall?.since ?? result?.at ?? status.startedAt ?? null, resultAt: result?.at ?? null,
    why: [stalled && `${stalled.key}: stalled-on-provider`, result ? `${result.conclusion}: ${result.summary}` : `${pool.state}, ${pace.ended} of ${pace.planned} ended`, why && `Needs you: ${why}`].filter(Boolean).join('. '),
    worker: null, machine: null, attempts: 1, sessionId: null, tokens, cost,
    owed: result && (pool.requests || why || result.conclusion !== 'met') ? 'verdict' : undefined,
  };
}

export function squadDetail(squad: Squad, now: number) {
  const { pool, status } = squad;
  const result = pool.result ?? composeResult(pool);
  const { why, tokens, cost, spendMissing } = unitStatus(pool, status);
  const obstacles = squadItems(squad, now).filter(t => t.stuck || t.state === 'stopped' || t.state === 'needs decision' || t.state === 'planned');
  return [`${shownId(pool.poolId)}: ${pool.goal} (${pool.state})`, result && resultText(result),
    `Spent: ${tokens} tokens, $${cost.toFixed(2)}${spendMissing ? ' (partial)' : ''}.`,
    why && `Needs you: ${why}`, ...obstacles.map(t => `${t.id}: ${t.why ?? t.state}`)].filter(Boolean).join('\n');
}

export const rememberFollowUps = (read: (poolId: string) => Pool | null) => {
  const known = new Map<string, { revision: number; ids: string[] }>();
  return ({ poolId, revision }: Pick<Pool, 'poolId' | 'revision'>) => {
    const kept = known.get(poolId);
    if (kept?.revision === revision) return kept.ids;
    const pool = read(poolId);
    const ids = pool ? followUpsOf(pool) : [];
    known.set(poolId, { revision, ids });
    return ids;
  };
};
type TaskStatus = Squad['status']['tasks'][number];

const WHY_SHOWN = 240;
const CLOSE = 'squad.resolve with decision "close"';

const blockerText = (blocker: Blocker) => {
  switch (blocker.reason) {
    case 'paused': return 'its squad is paused';
    case 'squad-limit': return `squad limit reached, ${blocker.running} of ${blocker.limit} agents running`;
    case 'role-limit': return `role limit reached for ${blocker.role}, ${blocker.running} of ${blocker.limit} agents running`;
    case 'worker': return `worker ${blocker.worker} is on ${blocker.key}`;
    case 'dependency': return `${blocker.key} (${blocker.state})`;
    case 'resource': return `${blocker.name} is held by ${blocker.key ? `${blocker.squadId}/${blocker.key}` : blocker.squadId}`;
  }
};

const titleOf = (pool: Pool, key: string) => oneLine(pool.tasks.find((task) => task.key === key)?.title ?? key, 100);

const blockerCause = (pool: Pool, blocker: Blocker): Cause => {
  switch (blocker.reason) {
    case 'paused': return { code: 'squadPaused' };
    case 'squad-limit': case 'role-limit': return { code: 'agentLimit', count: blocker.running, of: blocker.limit };
    case 'worker': return { code: 'workerBusy', name: titleOf(pool, blocker.key) };
    case 'dependency': return { code: 'dependsOn', name: titleOf(pool, blocker.key) };
    case 'resource': return { code: 'lockHeld', name: blocker.name };
  }
};

const queued = (pool: Pool, { waitingFor = [], queuedAt }: TaskStatus): Placed => {
  const since = queuedAt ?? null;
  const dependencies = waitingFor.filter(({ reason }) => reason === 'dependency');
  const [first] = dependencies.length ? dependencies : waitingFor;
  const cause = first && { ...blockerCause(pool, first), ...(dependencies.length > 1 && { count: dependencies.length - 1 }) };
  if (dependencies.length) return { state: 'planned', since, why: `waits for ${dependencies.map(blockerText).join(', ')}`, cause };
  return { state: 'ready', since, cause, why: waitingFor.length ? waitingFor.map(blockerText).join('; ') : 'starts as soon as the scheduler takes it' };
};

const waitOf = ({ updates = [], waitSince, lastOutputAt }: NonNullable<Item['attempt']>) => {
  const update = updates.at(-1);
  if (update?.state !== 'waiting') return null;
  const first = updates[updates.findLastIndex(({ state }) => state !== 'waiting') + 1]?.minutes;
  const summary = oneLine(update.waitingFor ?? update.summary, 140);
  const cause: Cause = { code: 'waits', name: summary, at: waitSince, of: first };
  return { cause, text: waitingFor(summary, waitSince, lastOutputAt) };
};

const running = (attempt: NonNullable<Item['attempt']>, now: number): Placed => {
  const since = attempt.claimedAt ?? null;
  const progress = attempt.progressAt ?? attempt.claimedAt ?? 0;
  const wait = waitOf(attempt);
  if (attempt.resolution) return { state: 'working', since, why: `being stopped: ${oneLine(attempt.resolution.reason, 140)}`, cause: { code: 'stopping' }, said: oneLine(attempt.resolution.reason, 140) };
  if (attempt.providerStall) return { state: 'stopped', stuck: true, since: attempt.providerStall.since, why: 'stalled-on-provider', cause: { code: 'silent', at: attempt.providerStall.since } };
  if (wait) return { state: 'working', since, why: wait.text, cause: wait.cause };
  if (attempt.stallAt !== undefined && attempt.stallAt >= progress) {
    return { state: 'working', since, stuck: true, cause: { code: 'silent', at: progress }, why: `no sign of work for ${minutesBetween(progress, now)} min` };
  }
  const update = attempt.updates?.at(-1);
  const said = update ? oneLine(update.summary, 160) : null;
  return { state: 'working', since, why: said, said };
};

const blocked = ({ history, question, finishedAt }: Item): Placed => {
  const report = history?.at(-1)?.report;
  const asks = Boolean(report?.question) || report?.state === 'needs-decision' || report?.outcome === 'blocked';
  const said = question ? oneLine(question, WHY_SHOWN) : null;
  return { state: asks ? 'needs decision' : 'stopped', since: finishedAt ?? null, why: said, said, cause: { code: asks ? 'needsLead' : 'failed' }, settledBy: `squad.answer or ${CLOSE}` };
};

const finished = (pool: Pool, item: Item): Placed => {
  const { finishedAt = null, summary, outcome, question, escalated, accepted } = item;
  if (accepted) return { state: 'landed', since: finishedAt, why: null };
  if (pool.state === 'stopped') return { state: 'dropped', since: finishedAt, why: 'its squad was stopped' };
  if (pool.closedAt !== undefined) return { state: 'landed', since: finishedAt, why: 'its squad was closed' };
  const said = summary ? oneLine(summary, WHY_SHOWN) : null;
  const verdict = outcome && outcome !== 'pass' ? `ended as ${outcome}: ` : '';
  const why = said ? `${verdict}${said}` : verdict || null;
  const checks = pool.tasks.filter((task) => task.verifies === item.key && task.state !== 'cancelled' && !task.accepted);
  const open = checks.find(({ state }) => state !== 'done');
  if (open) return { state: 'working', since: finishedAt, why: `done, its check ${open.key} is ${open.state}`, cause: { code: 'checkRuns', name: titleOf(pool, open.key) }, said };
  if (outcome === 'pass') {
    const [check] = checks;
    if (check) return { state: 'planned', since: finishedAt, why: `passed, its check ${check.key} ended as ${check.outcome ?? 'no verdict'} and is yours to settle`, cause: { code: 'settlesCheck', name: titleOf(pool, check.key) }, said: check.summary ? oneLine(check.summary, WHY_SHOWN) : null };
    return { state: 'submitted', since: finishedAt, why: `passed, waits for your acceptance: ${why ?? ''}`, cause: { code: 'waitsAcceptance' }, said, owed: 'work', settledBy: 'squad.accept or squad.rework' };
  }
  if (question) {
    return { state: 'needs decision', since: finishedAt, why: `${escalated ? 'correction limit reached; ' : 'work after it is held; '}${why ?? ''}`, cause: { code: escalated ? 'correctionLimit' : 'needsLead' }, said, settledBy: escalated ? 'squad.resolve' : `squad.rework or ${CLOSE}` };
  }
  return { state: 'submitted', since: finishedAt, why, cause: { code: 'toJudge' }, said, owed: outcome === 'fail' ? 'verdict' : outcome ? 'work' : undefined };
};

const place = (pool: Pool, item: Item, status: TaskStatus, now: number): Placed => {
  if (item.state === 'queued') return queued(pool, status);
  if (item.state === 'running' && item.attempt) return running(item.attempt, now);
  if (item.state === 'blocked') return pool.state === 'stopped' ? { state: 'dropped', since: item.finishedAt ?? null, why: 'its squad was stopped' } : blocked(item);
  if (item.state === 'cancelled') return { state: 'dropped', since: item.finishedAt ?? null, why: item.reason ? oneLine(item.reason, WHY_SHOWN) : null, said: item.reason ? oneLine(item.reason, WHY_SHOWN) : null };
  return finished(pool, item);
};

export const taskId = (pool: Pool, key: string) => `${shownId(pool.poolId)}/${key}`;

export const squadItems = ({ pool, status }: Squad, now: number): BoardItem[] => {
  const statuses = new Map(status.tasks.map((task) => [task.key, task]));
  return members(pool).flatMap((item) => {
    const task = statuses.get(item.key);
    if (!task) return [];
    const { stuck = false, ...placed } = place(pool, item, task, now);
    const known = !task.spent.missing || task.spent.tokens > 0;
    return [{
      id: taskId(pool, item.key), kind: 'task' as const, title: oneLine(item.title ?? item.key, 100),
      outcome: oneLine(item.acceptance ?? item.title ?? item.brief, WHY_SHOWN), ...placed, stuck,
      worker: (task.worker === 'fresh' ? null : task.worker) ?? task.sessionId ?? null, model: task.model ?? null, machine: task.machine ?? null, attempts: item.attempts,
      tokens: known ? task.spent.tokens : null, cost: known ? task.spent.cost : null,
      resultAt: item.finishedAt ?? null, sessionId: task.sessionId ?? item.history?.at(-1)?.sessionId ?? null,
    }];
  });
};

export const followUpsOf = (pool: Pool) => pool.tasks.flatMap(({ followUp, state }) =>
  (followUp && state !== 'cancelled' ? [`${shownId(followUp.squadId)}/${followUp.key}@${followUp.attempt}`] : []));
