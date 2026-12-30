import { composeRecords } from './record-result.js';
import type { Pool } from './contracts.js';
import { coordinatorTask, members, reservedForLead } from './coordinator.js';
import { shownId } from './names.js';
import type { poolStatus } from './status.js';

export function composeResult(pool: Pool): Pool['result'] {
  if (pool.requests || !['done', 'stopped'].includes(pool.state)) return;
  return composeRecords(members(pool));
}

export function manualBatches(pool: Pool) {
  const groups = new Map<number, Pool['tasks']>();
  for (const task of members(pool)) {
    if (!task.batch && task.source) continue;
    const batch = task.batch ?? 1;
    const group = groups.get(batch) ?? [];
    group.push(task);
    groups.set(batch, group);
  }
  return Array.from(groups, ([batch, tasks]) => {
    const saved = pool.batches?.find(b => b.batch === batch);
    const ended = tasks.every(t => t.state === 'done' || t.state === 'cancelled');
    return { batch, outcome: saved?.outcome ?? pool.goal, authority: saved?.authority ?? pool.authority,
      result: ended ? composeRecords(tasks) : undefined };
  });
}

export function unitStatus(pool: Pool, status: ReturnType<typeof poolStatus>) {
  const tasks = members(pool);
  const manager = coordinatorTask(pool);
  const result = pool.result ?? composeResult(pool);
  const reasons = manager ? [manager.question, result?.decision, ...tasks.filter(t => t.question && reservedForLead(pool, t)).map(t => t.question)] : tasks.map(t => t.question);
  if (manager?.attempt?.stallAt && manager.attempt.stallAt >= (manager.attempt.progressAt ?? 0)) reasons.push('Coordinator silent, claim still active');
  const why = reasons.filter(Boolean).join('\n') || undefined;
  return {
    squadId: shownId(pool.poolId), title: pool.title, goal: pool.goal, state: pool.state, revision: pool.revision,
    running: status.running, blocked: status.blocked,
    limit: pool.limit, queue: status.tasks.flatMap(t => t.state === 'queued' && !t.replyTo && t.key !== manager?.key
      ? [{ key: t.key, title: t.title, why: t.why }] : []),
    stalled: pool.tasks.flatMap(t => t.attempt?.providerStall ? [{ key: t.key, state: 'stalled-on-provider', ...t.attempt.providerStall }] : []),
    pace: { planned: tasks.length, ended: tasks.filter(t => t.state === 'done' || t.state === 'cancelled' || (t.state === 'blocked' && !t.continueAfterQuestion)).length,
      working: tasks.filter(t => t.attempt && !t.attempt.providerStall).length, waiting: tasks.filter(t => t.state === 'blocked' || t.state === 'queued').length },
    tokens: status.tokens, cost: status.cost, spendMissing: status.spendMissing, needsLead: Boolean(why), why,
  };
}

