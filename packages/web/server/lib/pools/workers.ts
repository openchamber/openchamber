import { isDeepStrictEqual } from 'node:util';
import type { Attempt, Item, Pool, Profile, Report, Spent, Usage } from './contracts.js';

export function workerFor(item: Item, profile: Profile) {
  const name = item.worker ?? profile.worker;
  return item.verifies || item.legacyVerify || name === 'fresh' ? undefined : name;
}

const bindingName = (item: Item, worker?: string) => worker ?? `@${item.key}`;

export function resumeWorker(pool: Pool, item: Item, profile: Profile) {
  const worker = workerFor(item, profile);
  if (item.replyTo) return { worker };
  const binding = pool.bindings?.find(b => b.name === bindingName(item, worker));
  const continuing = item.continueAfterQuestion || (item.phaseIndex ?? 0) > 0 || (item.reworks && !item.verifies && !item.legacyVerify
    && (item.worker ?? profile.worker) !== 'fresh');
  if (!binding || (!worker && !continuing) || binding.model !== profile.model || !isDeepStrictEqual(binding.target, profile.target)) {
    return { worker };
  }
  return { worker, afterIdleId: binding.idleId, sessionId: binding.sessionId, placed: binding.placed, baseline: binding.baseline };
}

export function delta(attempt: Attempt, total?: { tokens?: number | undefined; cost?: number | undefined } | null): Spent {
  const base = attempt.baseline;
  if (attempt.afterIdleId && !base) return { tokens: 0, cost: 0, missing: true };
  const tokens = total?.tokens === undefined ? undefined : total.tokens - (base?.tokens ?? 0);
  const cost = total?.cost === undefined ? undefined : total.cost - (base?.cost ?? 0);
  return { tokens: Math.max(0, tokens ?? 0), cost: Math.max(0, cost ?? 0),
    missing: tokens === undefined || cost === undefined || tokens < 0 || cost < 0 };
}

export function closeAttempt(pool: Pool, item: Item, result?: Report, failure?: string, usage?: Usage | null, idleId?: string, context?: string) {
  const attempt = item.attempt;
  if (!attempt) throw new Error('The task has no current worker');
  const { placed, profile, sessionId, worker } = attempt;
  const baseline = usage ? {
    tokens: usage.input + usage.output + usage.reasoning + usage.cacheRead + usage.cacheWrite, cost: usage.cost, missing: false,
  } : undefined;
  const spent = sessionId ? delta(attempt, baseline) : undefined;
  if (spent) {
    const past = item.spent ?? { tokens: 0, cost: 0, missing: Boolean(item.sessionId) };
    item.spent = { tokens: past.tokens + spent.tokens, cost: past.cost + spent.cost, missing: past.missing || spent.missing };
  }
  if (!item.replyTo) {
    const name = bindingName(item, worker);
    pool.bindings = (pool.bindings ?? []).filter(b => b.name !== name);
    if (sessionId && idleId) {
      const uncounted = worker ? undefined : attempt.baseline ?? (attempt.afterIdleId ? undefined : { tokens: 0, cost: 0, missing: false });
      pool.bindings.push({ name, sessionId, idleId, model: profile.model, target: profile.target, placed, baseline: baseline ?? uncounted });
    }
  }
  item.machine = placed ? { nodeId: placed.nodeId, name: placed.name } : null;
  item.sessionId = sessionId;
  item.model = profile.model;
  item.finishedAt = Date.now();
  (item.history ??= []).push({
    attempt: item.attempts, worker, sessionId, machine: placed?.name, machineId: placed?.nodeId,
    model: profile.model, startedAt: attempt.claimedAt, finishedAt: item.finishedAt, spent, context,
    reason: failure?.slice(0, 8000) || item.reason || item.answer, phase: item.phases?.[item.phaseIndex ?? 0]?.name,
    report: result, updates: attempt.updates, outcome: item.outcome, requestedHelp: attempt.requestedHelp,
  });
  delete item.attempt;
}
