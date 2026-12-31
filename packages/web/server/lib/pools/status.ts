import type { Item, Pool, Spent } from './contracts.js';
import { blockers, heldResources, projection, type Held } from './queue.js';
import { shown } from './names.js';
import type { PoolPlan } from './store.js';
import { delta } from './workers.js';
import { coordinatorTask } from './coordinator.js';
import { occupiedNames, queueReason, queueText } from './queue-reasons.js';
import { needs, working } from './member-wait.js';

export interface LiveUsage { tokens?: number | undefined; cost?: number | undefined; updatedAt?: number | undefined }
export type UsageOf = (sessionId: string, nodeId: string | null) => LiveUsage | null;

const NOTHING: Spent = { tokens: 0, cost: 0, missing: false };

function spending(task: Item, live: LiveUsage | null): Spent {
  const past = task.spent ?? { ...NOTHING, missing: Boolean(task.sessionId) };
  if (!task.attempt?.sessionId) return past;
  const current = delta(task.attempt, live);
  return { tokens: past.tokens + current.tokens, cost: past.cost + current.cost, missing: past.missing || current.missing };
}

function taskStatus(pool: Pool, item: Item, held: Held, usageOf: UsageOf, now: number) {
  const { attempt, machine } = item;
  const live = attempt?.sessionId ? usageOf(attempt.sessionId, attempt.placed?.nodeId ?? null) : null;
  const progress = Math.max(attempt?.progressAt ?? 0, live?.updatedAt ?? 0);
  const update = attempt?.updates?.at(-1);
  return {
    key: item.key, title: item.title, role: item.role, state: attempt?.providerStall ? 'stalled-on-provider' as const : item.state, attempts: item.attempts, accepted: item.accepted,
    outcome: item.outcome, phaseIndex: item.phaseIndex, reworks: item.reworks, verifies: item.verifies,
    escalated: item.escalated, requireAcceptance: item.requireAcceptance, replyTo: item.replyTo, replyAttempt: item.replyAttempt,
    queuedAt: item.queuedAt, startedAt: item.startedAt, finishedAt: item.finishedAt,
    dependsOn: item.dependsOn, ...(item.resources.length && { resources: item.resources }), dependencyConditions: item.dependencyConditions,
    brief: item.brief.slice(0, 240), summary: item.summary?.slice(0, 240), acceptance: item.acceptance?.slice(0, 240),
    question: item.question?.slice(0, 240),
    truncated: [item.brief, item.summary, item.acceptance, item.question, update?.summary].some(s => s && s.length > 240) || undefined,
    spent: spending(item, live), worker: attempt?.worker ?? item.history?.at(-1)?.worker ?? item.worker,
    progress: attempt?.providerStall ? { state: 'stalled-on-provider', summary: 'model provider did not answer', ...attempt.providerStall }
      : update && { state: update.state, summary: update.summary.slice(0, 240) },
    reported: attempt?.report ? true : undefined, stopping: attempt?.resolution?.decision,
    sessionId: attempt ? attempt.sessionId : item.sessionId,
    context: attempt ? undefined : item.history?.at(-1)?.context,
    model: attempt?.profile.model ?? item.model,
    machine: attempt ? attempt.placed?.name : machine?.name,
    claimedAt: attempt?.claimedAt,
    progressAt: progress || undefined,
    waitSince: attempt?.waitSince, lastOutputAt: attempt?.lastOutputAt,
    waitingOn: attempt?.waitSince !== undefined ? update?.waitingOn : undefined,
    starting: attempt && !attempt.sessionId ? true : undefined,
    runningMinutes: attempt?.claimedAt === undefined ? undefined : Math.max(0, Math.floor((now - attempt.claimedAt) / 60_000)),
    waitingFor: item.state === 'queued' ? blockers(pool, item, held) : undefined,
  };
}

export function poolStatus(pool: Pool, plans: PoolPlan[], usageOf: UsageOf, now: number) {
  const held = heldResources(plans);
  const names = occupiedNames(pool.owner, plans);
  const tasks = pool.tasks.map(item => {
    const task = taskStatus(pool, item, held, usageOf, now);
    const reasons = task.waitingFor?.map(b => b.reason === 'resource' ? names.get(b.name) ?? queueReason(pool, b) : queueReason(pool, b));
    const parked = needs(item.attempt, now);
    return { ...task, reasons, parked, working: Boolean(working(item)), why: parked ?? (reasons && queueText(reasons)) };
  });
  const manager = coordinatorTask(pool)?.key;
  const queued = tasks.filter(task => task.state === 'queued' && !task.replyTo && task.key !== manager);
  const times = queued.flatMap(task => task.queuedAt ?? []);
  const summary = shown(projection(pool));
  return {
    ...summary, now, limit: pool.limit,
    claimable: queued.filter(task => !task.waitingFor?.length).length,
    oldestQueuedAt: times.length ? Math.min(...times) : undefined,
    tokens: tasks.reduce((sum, task) => sum + task.spent.tokens, 0),
    cost: tasks.reduce((sum, task) => sum + task.spent.cost, 0),
    spendMissing: tasks.some(task => task.spent.missing),
    tasks,
  };
}
