import type { Item, Pool, Spent } from './contracts.js';
import { blockers, heldResources, projection, type Held } from './queue.js';
import { shown } from './names.js';
import type { PoolPlan } from './store.js';

export interface LiveUsage { tokens?: number | undefined; cost?: number | undefined; updatedAt?: number | undefined }
export type UsageOf = (sessionId: string, nodeId: string | null) => LiveUsage | null;

const NOTHING: Spent = { tokens: 0, cost: 0, missing: false };

function spending(task: Item, live: LiveUsage | null): Spent {
  const past = task.spent ?? { ...NOTHING, missing: Boolean(task.sessionId) };
  if (!task.attempt?.sessionId) return past;
  return {
    tokens: past.tokens + (live?.tokens ?? 0), cost: past.cost + (live?.cost ?? 0),
    missing: past.missing || live?.tokens === undefined || live.cost === undefined,
  };
}

function taskStatus(pool: Pool, item: Item, held: Held, usageOf: UsageOf, now: number) {
  const { attempt, machine, ...task } = item;
  const live = attempt?.sessionId ? usageOf(attempt.sessionId, attempt.placed?.nodeId ?? null) : null;
  const progress = Math.max(attempt?.progressAt ?? 0, live?.updatedAt ?? 0);
  return {
    ...task, spent: spending(item, live),
    sessionId: attempt ? attempt.sessionId : task.sessionId,
    model: attempt?.profile.model ?? task.model,
    machine: attempt ? attempt.placed?.name : machine?.name,
    claimedAt: attempt?.claimedAt,
    progressAt: progress || undefined,
    starting: attempt && !attempt.sessionId ? true : undefined,
    runningMinutes: attempt?.claimedAt === undefined ? undefined : Math.max(0, Math.floor((now - attempt.claimedAt) / 60_000)),
    waitingFor: item.state === 'queued' ? blockers(pool, item, held) : undefined,
  };
}

export function poolStatus(pool: Pool, plans: PoolPlan[], usageOf: UsageOf, now: number) {
  const held = heldResources(plans);
  const tasks = pool.tasks.map(item => taskStatus(pool, item, held, usageOf, now));
  const queued = tasks.filter(task => task.state === 'queued');
  const times = queued.flatMap(task => task.queuedAt ?? []);
  const summary = shown(projection(pool));
  return {
    ...summary, now, limit: pool.limit,
    free: Math.max(0, pool.limit - pool.tasks.filter(task => task.attempt).length),
    queued: queued.length,
    claimable: queued.filter(task => !task.waitingFor?.length).length,
    oldestQueuedAt: times.length ? Math.min(...times) : undefined,
    tokens: tasks.reduce((sum, task) => sum + task.spent.tokens, 0),
    cost: tasks.reduce((sum, task) => sum + task.spent.cost, 0),
    spendMissing: tasks.some(task => task.spent.missing),
    tasks,
  };
}
