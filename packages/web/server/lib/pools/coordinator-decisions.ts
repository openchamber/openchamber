import type { Item, Pool, Report } from './contracts.js';
import { members, NoCoordinatorProgress, requireAnswers, reservedForLead as reserved } from './coordinator.js';
import { mutate } from './queue.js';
import { dependenciesFor, dependencyMet, verifierOf } from './dependencies.js';

function checkVerdict(pool: Pool, task: Item, decision: string, dependents?: string) {
  const name = `"${task.title ?? task.brief}" (${task.key})`;
  const call = (key: string, action: string) => `openchamber_report {state:"done",summary,decisions:[{key:"${key}",decision:"${action}",reason}]}`;
  if (decision === 'accept' && task.state === 'done') {
    if (task.outcome !== 'pass') throw new Error(`${name} ended as ${task.outcome}. Request a correction with ${call(task.key, 'rework')}.`);
    const check = verifierOf(pool, task.key);
    if (check && !check.accepted) {
      const next = check.attempt || check.state === 'queued' ? 'openchamber_report {state:"waiting",summary}'
        : call(check.key, check.outcome === 'pass' ? 'accept' : 'rework');
      throw new Error(`${name} awaits "${check.title ?? check.brief}" (${check.key}), ${check.state}. Call ${next}.`);
    }
  }
  if (decision !== 'close' || dependents || task.outcome === 'pass') return;
  const held = pool.tasks.filter(t => (t.state === 'queued' || t.state === 'blocked') && t !== task
    && dependenciesFor(pool, t).includes(task.key) && !dependencyMet(pool, t, task.key));
  if (held.length) throw new Error(`${name} holds up ${held.map(t => `"${t.title}" (${t.key})`).join(', ')}. Repeat openchamber_report with dependents:"start" to use this result or "cancel" to drop dependent work.`);
}

function grantCorrection(pool: Pool, target: Item) {
  const author = pool.tasks.find(t => t.key === target.verifies) ?? target;
  const check = pool.tasks.find(t => t.verifies === author.key && t.state !== 'cancelled');
  const limit = check?.maxRework ?? author.maxRework ?? 2;
  if ((author.reworks ?? 0) < limit && (target.reworks ?? 0) < limit) return false;
  if ((author.extraCorrections ?? 0) >= 3) throw new Error('Three extra corrections used. Close or re-plan this part.');
  author.extraCorrections = (author.extraCorrections ?? 0) + 1;
  return true;
}

export function decideForSquad(pool: Pool, manager: Item, report: Report, session: string) {
  if (!report.decisions?.length) return;
  const finished = members(pool).every(t => !t.question && (t.state === 'done' || t.state === 'cancelled'));
  const protectedTasks = pool.tasks.filter(t => reserved(pool, t)).map(task => ({ task, state: JSON.stringify(task) }));
  const seen = new Set<string>();
  for (const choice of report.decisions) {
    const target = pool.tasks.find(t => t.key === choice.key);
    const answering = 'answer' in choice || choice.decision === 'approve' || choice.decision === 'decline';
    if (!target || target === manager || (target.attempt && !(answering && target.question && target.attempt.report?.state === 'needs-decision')) || seen.has(target.key)) {
      throw new Error(`Cannot decide "${target?.title ?? choice.key}" (${choice.key}) in this squad: ${seen.has(choice.key) ? 'duplicate decision' : target?.state ?? 'unknown task'}. Check openchamber squad.status {all:true}.`);
    }
    seen.add(target.key);
    if (reserved(pool, target)) throw new Error(`The lead decides ${target.key} and its checks. Ask the lead.`);
    if (target.state === 'cancelled' || ('decision' in choice && target.accepted && choice.decision !== 'rework')) {
      const state = target.state === 'cancelled' ? 'cancelled' : target.closed ? 'closed' : 'accepted';
      requireAnswers(pool);
      const next = finished ? 'openchamber_report {state:"done",summary,evidence,result:{conclusion,remaining}}' : 'openchamber_report {state:"waiting",summary}';
      throw new NoCoordinatorProgress(`"${target.title}" (${target.key}) is already ${state}. Call ${next}.`);
    }
    if ('decision' in choice) checkVerdict(pool, target, choice.decision, 'dependents' in choice ? choice.dependents : undefined);
    const action = 'answer' in choice ? 'answer' : choice.decision;
    const reason = 'answer' in choice ? choice.answer : choice.reason;
    const count = target.decisions?.length ?? 0;
    if ('answer' in choice || choice.decision === 'approve' || choice.decision === 'decline') {
      if ('answer' in choice && !target.continueAfterQuestion) throw new Error('Use retry for a technical failure.');
      mutate(pool, 'squad.answer', choice);
    } else if (choice.decision === 'retry' && target.state === 'blocked') {
      grantCorrection(pool, target);
      target.reworks = (target.reworks ?? 0) + 1;
      mutate(pool, 'squad.answer', { key: choice.key, answer: choice.reason });
    } else if (choice.decision === 'retry' || choice.decision === 'rework') {
      mutate(pool, 'squad.rework', { key: choice.key, reason }, grantCorrection(pool, target));
    } else if (choice.decision === 'accept') {
      mutate(pool, 'squad.accept', { key: choice.key, reason });
    } else mutate(pool, 'squad.resolve', choice);
    const logged = target.decisions?.[count];
    if (logged) logged.by = session;
    else (target.decisions ??= []).push({ action, reason, by: session, at: Date.now(), attempt: target.attempts });
  }
  if (protectedTasks.some(({ task, state }) => JSON.stringify(task) !== state)) {
    throw new Error('The lead decides changes that affect reserved tasks and their checks.');
  }
  requireAnswers(pool);
  if (finished && !report.decisions.some(d => 'decision' in d && d.decision === 'close') && !report.tasks.some(t => !pool.tasks.some(old => old.key === t.key)) && !members(pool).some(t => t.state === 'queued')) {
    throw new NoCoordinatorProgress('Planned work has ended. Add missing work, ask the lead or submit the result.');
  }
}
