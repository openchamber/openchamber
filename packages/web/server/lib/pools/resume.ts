import type { Item, Pool, Report, Usage } from './contracts.js';
import { coordinatorTask, currentRequest, startRequest } from './coordinator.js';
import { closeAttempt } from './workers.js';

export function stopSquad(pool: Pool) {
  if (pool.requests) pool.stoppedTasks = pool.tasks
    .filter(t => t.state !== 'cancelled' && t.attempt?.resolution?.decision !== 'cancel')
    .map(t => ({ key: t.key, question: t.question ?? (!t.attempt?.questionAnswered && t.attempt?.report?.state === 'needs-decision'
      ? t.attempt.report.question : undefined) }));
  pool.state = 'stopping';
  pool.outbox = pool.outbox.filter(note => note.kind === 'question' && !note.key);
  delete pool.peerQuestion;
  for (const task of pool.tasks) {
    if (!task.attempt && task.state !== 'done') {
      task.state = 'cancelled';
      task.finishedAt ??= Date.now();
    }
    delete task.question;
  }
}

export function parkCoordinator(pool: Pool, item: Item, report?: Report, failure?: string, usage?: Usage | null, idleId?: string, context?: string) {
  if (report || failure || pool.state === 'stopping' || item !== coordinatorTask(pool)) return false;
  const update = item.attempt?.updates?.at(-1);
  closeAttempt(pool, item, update, undefined, usage, idleId, context);
  item.state = 'done';
  return true;
}

export function resumeStopped(pool: Pool) {
  const manager = coordinatorTask(pool);
  const request = currentRequest(pool);
  if (!manager || !request || pool.tasks.some(t => t.attempt)) throw new Error('Only a fully stopped coordinated squad with unfinished work can resume.');
  for (const task of pool.tasks) {
    if (task === manager || task.replyTo) continue;
    const saved = pool.stoppedTasks?.find(t => t.key === task.key);
    if (task.state === 'done') {
      if (saved?.question) task.question = saved.question;
      continue;
    }
    if (task.state !== 'cancelled') continue;
    if (pool.stoppedTasks ? !saved : task.decisions?.at(-1)?.action === 'cancel' || task.reason && !task.history?.length) continue;
    const last = task.history?.at(-1);
    const question = saved ? saved.question : (!task.answer && last?.report?.state === 'needs-decision' && (task.decisions?.at(-1)?.at ?? 0) < (last.finishedAt ?? 0)
      ? last.report.question : undefined);
    if (task.firstEnding?.state === 'stopped') delete task.firstEnding;
    task.accepted = false;
    if (question) {
      task.state = 'blocked';
      task.question = question;
      task.continueAfterQuestion = true;
    } else {
      task.state = 'queued';
      task.queuedAt = Date.now();
      delete task.finishedAt;
      const worker = task.worker ?? pool.roles.find(r => r.name === task.role)?.worker;
      if (last && !last.report && !task.verifies && !task.legacyVerify && worker !== 'fresh') {
        task.continueAfterQuestion = true;
        task.continuation = 'The squad was stopped. Inspect your existing changes and continue unfinished work without repeating completed steps.';
      }
    }
  }
  delete pool.stoppedTasks;
  pool.outbox = pool.outbox.filter(note => note.kind === 'question' && !note.key);
  request.rejected = 0;
  startRequest(pool);
}
