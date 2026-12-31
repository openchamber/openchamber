import type { Item, Pool } from './contracts.js';

export const verifierOf = (pool: Pool, key: string) => pool.tasks.find(t => t.verifies === key && t.state !== 'cancelled');

export function dependenciesFor(pool: Pool, item: Item) {
  const keys = new Set(item.dependsOn);
  if (item.verifies) keys.add(item.verifies);
  for (const verifier of pool.tasks) {
    if (verifier.state === 'cancelled') continue;
    if (verifier.verifies && keys.has(verifier.key)) keys.add(verifier.verifies);
    if (verifier.verifies && verifier.verifies !== item.verifies && !verifier.dependsOn.includes(item.key) && keys.has(verifier.verifies)
      && !pool.tasks.find(t => t.key === verifier.verifies)?.closed) keys.add(verifier.key);
  }
  return [...keys];
}

export function canAnalyze(pool: Pool, task: Item) {
  return !task.requireAcceptance && !task.verifies && !verifierOf(pool, task.key)
    && task.history?.at(-1)?.report?.state !== 'failed';
}

export const passGate = (pool: Pool, item: Item, key: string) =>
  item.verifies === key || Boolean(verifierOf(pool, key)?.dependsOn.includes(item.key));

export function dependencyMet(pool: Pool, item: Item, key: string) {
  const task = pool.tasks.find(t => t.key === key);
  if (task?.state !== 'done') return false;
  const condition = item.dependencyConditions?.[key] ?? 'accepted';
  if (task.closed) return condition !== 'pass';
  if (passGate(pool, item, key)) return !task.outcome || task.outcome === 'pass';
  if (condition === 'result' && canAnalyze(pool, task)) {
    return task.outcome !== 'blocked' && task.outcome !== 'ready';
  }
  return task.accepted !== false && (task.outcome === 'pass' || (!task.outcome && condition === 'accepted'));
}

export function impossibleDependencies(pool: Pool) {
  const byKey = new Map(pool.tasks.map(t => [t.key, t]));
  const problems: string[] = [];
  for (const task of pool.tasks) {
    if (task.state !== 'queued' || task.replyTo) continue;
    for (const key of dependenciesFor(pool, task)) {
      const dep = byKey.get(key);
      if (dep && dep.state !== 'cancelled') {
        if (dep.state !== 'done' || dep.question || dependencyMet(pool, task, key)) continue;
        const verifier = verifierOf(pool, key);
        if (!dep.closed && verifier && (verifier.state !== 'done' || verifier.question)) continue;
      }
      const reason = dep?.closed ? 'closed' : dep?.state === 'done' ? 'finished without the required result' : dep?.state ?? 'missing';
      problems.push(`${task.key} cannot start because ${key} is ${reason}; re-plan or cancel ${task.key}.`);
    }
  }
  return problems;
}
