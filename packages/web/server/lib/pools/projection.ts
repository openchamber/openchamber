import type { Item, Pool } from './contracts.js';
import { coordinatorTask, members, reservedForLead } from './coordinator.js';
import { parked, working } from './member-wait.js';

export function taskTotals({ tasks }: Pool) {
  return {
    startedAt: tasks.reduce<number | undefined>((at, task) => task.startedAt == null ? at : Math.min(at ?? task.startedAt, task.startedAt), undefined),
    tokens: tasks.reduce((sum, task) => sum + (task.spent?.tokens ?? 0), 0),
    issues: tasks.filter(task => task.state === 'done' && task.outcome === 'fail').length,
    updatedAt: tasks.reduce((at, task) => Math.max(at, task.queuedAt ?? 0, task.startedAt ?? 0, task.finishedAt ?? 0,
      task.attempt?.progressAt ?? 0, task.decisions?.at(-1)?.at ?? 0), 0),
  };
}

export function projection(pool: Pool) {
  const { poolId, goal, state, revision } = pool;
  const tasks = members(pool);
  const count = (value: Item['state']) => tasks.filter(t => t.state === value).length;
  const issue = tasks.find(t => t.outcome === 'fail') ?? tasks.find(t => t.state === 'blocked') ?? tasks.find(t => t.outcome === 'partial');
  const outcome = issue?.outcome ?? (state === 'done' && tasks.every(t => t.outcome === 'pass') ? 'pass' : undefined);
  const last = issue ?? tasks.filter(t => t.summary).sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0];
  return { poolId, goal, state, revision, title: pool.title, closedAt: pool.closedAt, outcome, summary: (pool.requests && pool.result?.summary || last?.question || last?.summary)?.slice(0, 240),
    followUps: tasks.flatMap(({ key, title, followUp }) => followUp ? [{ key, title, followUp }] : []),
    ...taskTotals(pool), accepted: tasks.filter(t => t.accepted).length, total: tasks.length, done: count('done'),
    running: tasks.filter(working).length, queued: count('queued') + tasks.filter(t => parked(t.attempt)).length,
    blocked: count('blocked'), questions: pool.tasks.flatMap(t => t.question && (!pool.requests || t === coordinatorTask(pool) || reservedForLead(pool, t)) ? [{ key: t.key, question: t.question }] : []) };
}
