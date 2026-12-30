import type { Attempt, Item, Pool } from './contracts.js';
import { dependenciesFor, dependencyMet } from './dependencies.js';

export function parked(attempt: Attempt | undefined) {
  return attempt?.parked && !attempt.report;
}

export function checkWait(pool: Pool, member: Item, ids: string[]) {
  const seen = new Set<string>();
  const tasks = new Map(pool.tasks.map(t => [t.key, t]));
  function reaches(key: string): boolean {
    if (key === member.key) return true;
    const task = tasks.get(key);
    if (!task || seen.has(key)) return false;
    seen.add(key);
    if (parked(task.attempt)) return task.attempt?.updates?.at(-1)?.waitingOn?.some(reaches) ?? false;
    return task.state === 'queued' && dependenciesFor(pool, task).some(dep => !dependencyMet(pool, task, dep) && reaches(dep));
  }
  for (const key of ids) {
    const task = tasks.get(key);
    if (task && reaches(key)) throw new Error(`"${task.title ?? task.brief}" (${key}) is itself waiting for your task, so neither of you would ever resume. Deliver what you can without it, or ask the coordinator with openchamber_report {state:"needs-decision",summary,question}.`);
  }
}

export function allParked(tasks: Item[]) {
  const open = tasks.filter(t => t.attempt || t.state === 'queued' || t.state === 'blocked' || t.question);
  return open.length && open.every(t => parked(t.attempt)) ? open : [];
}

export function parkedLines(tasks: Item[], now?: number) {
  return tasks.map(t => {
    const since = t.attempt?.waitSince ?? 0;
    const age = now === undefined ? since : `${Math.floor((now - since) / 60000)} min`;
    return `"${t.title ?? t.brief}" (${t.key}), ${age}: ${t.attempt?.updates?.at(-1)?.summary}`;
  }).join('\n');
}

export function needs(attempt: Attempt | undefined, now: number) {
  if (!attempt || !parked(attempt)) return;
  const minutes = Math.floor((now - (attempt.waitSince ?? now)) / 60000);
  return `parked, needs: ${attempt.updates?.at(-1)?.summary} (${minutes} min)`;
}

export function memberResult(pool: Pool, attempt: Attempt) {
  if (!parked(attempt)) return;
  const keys = attempt.updates?.at(-1)?.waitingOn;
  if (!keys?.length) return;
  const task = pool.tasks.find(t => keys.includes(t.key) && (t.state === 'done' || t.state === 'cancelled'));
  if (!task) return;
  const result = { key: task.key, title: task.title, state: task.state, outcome: task.outcome, summary: task.summary ?? task.reason };
  const full = JSON.stringify({ ...result, evidence: task.evidence, findings: task.findings, artifacts: task.artifacts });
  return full.length <= 64000 ? full : JSON.stringify(result);
}

export function observeMember(claim: Attempt, next: 'active' | 'idle' | 'job') {
  if (claim.report || claim.delivered || claim.resolution) return false;
  if (next === 'active') delete claim.idleSince;
  else claim.idleSince ??= Date.now();
  claim.jobRunning = next === 'job';
  return true;
}

export function working(item: Item) {
  const attempt = item.attempt;
  return attempt?.admitted && !attempt.delivered && !attempt.providerStall && !parked(attempt)
    && (attempt.idleSince === undefined || attempt.jobRunning);
}
