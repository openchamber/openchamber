import { NOTHING, spendText, type Entry, type Kind, type SquadTask, type Spend } from '../budgets/contracts.js';
import type { WorkflowAgentSessions } from '../workflows/contracts.js';
import type { Attempt, Item, Pool } from './contracts.js';
import { shownId, storedId } from './names.js';
import type { PoolStore } from './store.js';
import { spending, type LiveUsage, type UsageOf } from './status.js';

const REMOTE_MS = 2 * 60_000;
const REPORT_SHOWN = 600;
const ENDED = ['stopped', 'stopping'];

export interface SquadBudgets {
  running: () => SquadTask[];
  readRemote: () => Promise<void>;
  warn: (task: SquadTask, text: string, at: number) => boolean;
  stop: (task: SquadTask, limit: number) => boolean;
  entries: (squad: string) => Omit<Entry, 'project'>[] | null;
  setBudget: (owner: string, item: string, budget: number) => string | null;
  all: () => string[];
  wake: () => void;
}
interface Options {
  store: Pick<PoolStore, 'plans' | 'get' | 'ids'>;
  agents: Pick<WorkflowAgentSessions, 'readUsage'>;
  usageOf: UsageOf;
  isSubmitting: (fence: string) => boolean;
  update: (id: string, change: (pool: Pool) => boolean) => boolean;
  wake: () => void;
}

const kindOf = ({ role, area }: Item, model: string | null): Kind => ({ source: 'squad', kind: role, model, ...(area?.length && { area: [...area].sort().join(',') }) });
const lastReport = ({ attempt, history }: Item) => (attempt?.updates?.at(-1) ?? history?.at(-1)?.report)?.summary.slice(0, REPORT_SHOWN) ?? null;
const canStop = ({ sessionId, admitted, report, delivered, resolution }: Attempt) => Boolean(sessionId && admitted && !report && !delivered && !resolution);

export const stopQuestion = (spent: Spend, limit: number, report: string | null) => [
  `Stopped at its limit: it spent ${spendText(spent)} and may take ${spendText({ tokens: limit, cost: 0 })}. Its copy and its session are kept.`,
  report ? `Its last report: ${report}` : 'It has not reported yet.',
].join(' ');

export const stopInstruction = (key: string, spent: number) => [
  `To go on in the same session: squad.answer with squadId and squad:{key:"${key}",answer:"what to finish",budget:N}, where N is the tokens for the whole task, more than ${spent}.`,
  `For another brief, first squad.configure with squad:{tasks:[{key:"${key}",brief}]}, then the same squad.answer. To end it: squad.resolve with squad:{key:"${key}",decision:"close",reason}.`,
].join(' ');

const returnedOf = ({ history = [] }: Item): Spend => history.slice(0, -1).reduce((sum, { spent, outcome, report, reason }) => {
  const goesOn = outcome === 'ready' || Boolean(report?.question) || reason?.startsWith('Stopped at its limit');
  return goesOn || !spent ? sum : { tokens: sum.tokens + spent.tokens, cost: sum.cost + spent.cost };
}, NOTHING);

export function createSquadBudgets({ store, agents, usageOf, isSubmitting, update, wake }: Options) {
  const remote = new Map<string, LiveUsage & { at: number }>();
  const usage: UsageOf = (id, node) => usageOf(id, node) ?? (node ? remote.get(`${node}:${id}`) ?? null : null);

  const spentNow = (task: Item) => spending(task, task.attempt?.sessionId ? usage(task.attempt.sessionId, task.attempt.placed?.nodeId ?? null) : null).tokens;

  const active = () => store.plans().filter(({ workers }) => workers.length).flatMap(({ id }) => {
    const pool = store.get(id);
    return pool && !ENDED.includes(pool.state) ? pool.tasks.flatMap((task) => (task.attempt?.sessionId ? [{ pool, task, attempt: task.attempt, session: task.attempt.sessionId }] : [])) : [];
  });

  const running: SquadBudgets['running'] = () => active().filter(({ attempt }) => canStop(attempt)).map(({ pool, task, attempt, session }) => {
    const node = attempt.placed?.nodeId ?? null;
    const live = usage(session, node);
    const { tokens, cost } = spending(task, live);
    return {
      ...kindOf(task, attempt.profile.model), poolId: pool.poolId, item: `${shownId(pool.poolId)}/${task.key}`, owner: pool.owner, directory: pool.directory, fence: attempt.fence,
      budget: task.budget, warnedAt: attempt.warnedAt, spent: { tokens, cost }, report: lastReport(task),
      remote: node && live ? { id: `${node}:${session}`, total: { tokens: live.tokens ?? 0, cost: live.cost ?? 0 }, startedAt: task.startedAt ?? attempt.claimedAt ?? 0, base: NOTHING } : null,
    };
  });

  const readRemote = async () => {
    const wanted = active().flatMap(({ attempt: { placed }, session }) => (placed ? [{ key: `${placed.nodeId}:${session}`, session, directory: placed.directory }] : []));
    for (const key of remote.keys()) if (!wanted.some((one) => one.key === key)) remote.delete(key);
    await Promise.all(wanted.map(async ({ key, session, directory }) => {
      if (Date.now() - (remote.get(key)?.at ?? 0) < REMOTE_MS) return;
      const read = (await agents.readUsage({ directory, sessionId: session }).catch(() => null))?.usage;
      if (read) remote.set(key, { at: Date.now(), cost: read.cost, tokens: read.input + read.output + read.reasoning + read.cacheRead + read.cacheWrite });
    }));
  };

  const onRunning = ({ poolId, fence }: SquadTask, edit: (pool: Pool, task: Item, attempt: Attempt) => boolean) => {
    const changed = update(poolId, (pool) => {
      const task = pool.tasks.find(({ attempt }) => attempt?.fence === fence);
      return task?.attempt && canStop(task.attempt) && !ENDED.includes(pool.state) ? edit(pool, task, task.attempt) : false;
    });
    if (changed) wake();
    return changed;
  };

  const warn: SquadBudgets['warn'] = (given, text, at) => onRunning(given, (pool, task, attempt) => {
    if (attempt.warnedAt !== undefined) return false;
    attempt.warnedAt = at;
    pool.messages.push({ id: pool.messages.length + 1, at: Date.now(), from: 'owner', to: { task: task.key }, text, recipients: [task.key], pending: [task.key], addressed: [{ key: task.key, attempt: task.attempts }] });
    return true;
  });

  const stop: SquadBudgets['stop'] = (given, limit) => !isSubmitting(given.fence) && onRunning(given, (_pool, task, attempt) => {
    task.overBudget = limit;
    attempt.resolution = { decision: 'limit', reason: stopQuestion(given.spent, limit, given.report) };
    return true;
  });

  const entries: SquadBudgets['entries'] = (squad) => {
    const pool = store.get(squad);
    if (!pool) return null;
    return pool.tasks.flatMap((task) => {
      const { state, accepted, closed, spent, startedAt, finishedAt, replyTo, landing } = task;
      if (!spent || replyTo || !finishedAt || state === 'running' || state === 'queued') return [];
      const landed = state === 'done' && accepted && !landing?.open && !closed;
      const dropped = state === 'cancelled' || Boolean(closed) || (!landed && (pool.closedAt !== undefined || pool.state === 'stopped'));
      if (!landed && !dropped) return [];
      const id = `${shownId(pool.poolId)}/${task.key}`;
      const total = { tokens: spent.tokens, cost: spent.cost };
      return [{ ...kindOf(task, task.model ?? null), id, item: id, owner: pool.owner, directory: pool.directory, state: landed ? 'landed' as const : 'dropped' as const,
        at: finishedAt, startedAt: startedAt ?? finishedAt, spent: total, returned: landed ? returnedOf(task) : total }];
    });
  };

  const setBudget: SquadBudgets['setBudget'] = (owner, given, budget) => {
    const [squad = '', name] = given.split('/');
    let refusal: string | null = `${given} is not a task of your squads. An id is squad_…/task-key, as lead.board shows it.`;
    const saved = update(storedId(squad), (pool) => {
      const task = pool.tasks.find((one) => one.key === name);
      if (pool.owner !== owner || !task) return false;
      if (task.state === 'blocked') refusal = `${given} waits for your answer. Send the budget with it: squad.answer with squadId ${squad} and squad:{key:"${task.key}",answer,budget:${budget}}.`;
      else if (task.state !== 'queued' && task.state !== 'running') refusal = `${given} is ${task.state}. A budget is set while a task waits or works.`;
      else if (task.attempt?.resolution) refusal = `${given} is being stopped. Give the budget with squad.answer once lead.board says it needs a decision.`;
      else if (budget <= spentNow(task)) refusal = `${given} has already spent ${spentNow(task)} tokens. Give a budget for the whole task above that.`;
      else {
        raiseBudget(task, budget);
        refusal = null;
        return true;
      }
      return false;
    });
    if (saved) wake();
    return refusal;
  };

  return { usage, running, readRemote, warn, stop, entries, setBudget, all: () => store.ids(), wake };
}

export function raiseBudget(task: Item, budget: number | undefined) {
  const spent = task.spent?.tokens ?? 0;
  const next = budget ?? task.budget ?? 0;
  if ((budget !== undefined || task.overBudget !== undefined) && next <= spent) {
    throw new Error(`${task.key} has spent ${spent} tokens and its limit was ${task.overBudget ?? budget}. Give a budget for the whole task above that, for example squad:{key:"${task.key}",answer:"finish the tests",budget:${Math.ceil((spent * 1.5) / 1e5) * 1e5 || 1e5}}.`);
  }
  if (budget === undefined) return;
  task.budget = budget;
  delete task.attempt?.warnedAt;
}
