import type { Item, Pool, Report } from './contracts.js';
import { members, NoCoordinatorProgress } from './coordinator.js';
import { mutate } from './queue.js';

function reserved(pool: Pool, task: Item) {
  return task.requireAcceptance || task.escalated || pool.tasks.some(t =>
    (t.key === task.verifies || t.verifies === task.key) && (t.requireAcceptance || t.escalated));
}

export function decideForSquad(pool: Pool, manager: Item, report: Report, session: string) {
  if (!report.decisions?.length) return;
  const finished = members(pool).every(t => !t.question && (t.state === 'done' || t.state === 'cancelled'));
  const protectedTasks = pool.tasks.filter(t => reserved(pool, t)).map(task => ({ task, state: JSON.stringify(task) }));
  const seen = new Set<string>();
  for (const choice of report.decisions) {
    const target = pool.tasks.find(t => t.key === choice.key);
    if (!target || target === manager || target.attempt || seen.has(target.key)) {
      throw new Error('Choose one decision per inactive member of this squad.');
    }
    seen.add(target.key);
    if (reserved(pool, target)) throw new Error(`The lead decides ${target.key} and its checks. Ask the lead.`);
    if (target.state === 'cancelled' || ('decision' in choice && target.accepted && choice.decision !== 'rework')) {
      const state = target.state === 'cancelled' ? 'cancelled' : target.closed ? 'closed' : 'accepted';
      throw new NoCoordinatorProgress(`${target.key} is already ${state}. Submit the result or add missing work.`);
    }
    const action = 'answer' in choice ? 'answer' : choice.decision;
    const reason = 'answer' in choice ? choice.answer : choice.reason;
    const count = target.decisions?.length ?? 0;
    if ('answer' in choice || choice.decision === 'approve' || choice.decision === 'decline') {
      if ('answer' in choice && !target.continueAfterQuestion) throw new Error('Use retry for a technical failure.');
      mutate(pool, 'squad.answer', choice);
    } else if (choice.decision === 'retry') {
      if ((target.reworks ?? 0) >= (target.maxRework ?? 2)) throw new Error('Retry limit reached. Ask the lead.');
      target.reworks = (target.reworks ?? 0) + 1;
      mutate(pool, 'squad.answer', { key: choice.key, answer: choice.reason });
    } else if (choice.decision === 'accept' || choice.decision === 'rework') {
      mutate(pool, `squad.${choice.decision}`, { key: choice.key, reason });
    } else mutate(pool, 'squad.resolve', choice);
    const logged = target.decisions?.[count];
    if (logged) logged.by = session;
    else (target.decisions ??= []).push({ action, reason, by: session, at: Date.now(), attempt: target.attempts });
  }
  if (protectedTasks.some(({ task, state }) => JSON.stringify(task) !== state)) {
    throw new Error('The lead decides changes that affect reserved tasks and their checks.');
  }
  if (finished && !report.tasks.some(t => !pool.tasks.some(old => old.key === t.key)) && !members(pool).some(t => t.state === 'queued')) {
    throw new NoCoordinatorProgress('Planned work has ended. Add missing work, ask the lead or submit the result.');
  }
}
