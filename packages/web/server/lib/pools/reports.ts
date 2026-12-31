import type { Item, Pool, Report, Usage } from './contracts.js';
import { coordinatorTask, reservedForLead } from './coordinator.js';
import { closeAttempt } from './workers.js';
import { memberStall } from './supervision.js';

const hasNextPhase = (item: Item) => (item.phaseIndex ?? 0) + 1 < (item.phases?.length ?? 0);

export function holdText(pool: Pool, item: Item, text: string, usage?: Usage | null, idleId?: string, context?: string) {
  if (!pool.requests || pool.state === 'stopping' || item.replyTo || item === coordinatorTask(pool) ||
    item.question || !item.attempt?.reportRequired || item.attempt.parked || reservedForLead(pool, item)) return false;
  item.silentEnds = (item.silentEnds ?? 0) + 1;
  if (item.silentEnds >= 3) {
    const attempt = item.attempt;
    attempt.silentEnd = { idleId, context, usage };
    attempt.stallAt = Date.now();
    memberStall(pool, item, attempt, attempt.progressAt ?? attempt.claimedAt ?? attempt.stallAt, attempt.stallAt, text);
    return true;
  }
  closeAttempt(pool, item, undefined, undefined, usage, idleId, context);
  const last = item.history?.at(-1);
  if (last) last.lastReply = text;
  item.state = 'blocked';
  item.awaitingVerdict = true;
  pool.changedInstructions = true;
  return true;
}

export function acceptText(item: Item) {
  const last = item.history?.at(-1);
  if (!last?.lastReply) throw new Error('Missing worker reply');
  delete item.awaitingVerdict;
  item.summary = last.lastReply;
  item.evidence = [last.lastReply];
  item.outcome = last.outcome = hasNextPhase(item) ? 'ready' : 'pass';
}

export function validateReport(item: Item, result: Report) {
  if (item.replyTo && (result.tasks.length || (result.question && result.target && result.target !== 'owner'))) {
    throw new Error('A read-only reply cannot assign tasks or request another role. Ask the owner instead.');
  }
  if (result.state === 'progress' || result.state === 'waiting') return;
  if (result.state === 'needs-decision' && !result.question) throw new Error('Include the question for the owner');
  if (result.decisions?.length) return;
  if (result.question || result.state === 'failed' || result.outcome === 'blocked') return;
  const more = hasNextPhase(item);
  if (result.outcome === 'ready' && !more) throw new Error('This is the final phase. Report pass, fail or partial');
  if (more && (!result.outcome || result.outcome === 'pass')) throw new Error('Report ready when this phase is complete');
  if ((item.verifies || (item.legacyVerify && item.attempt?.reportRequired)) && !result.outcome) throw new Error('Verification needs an explicit outcome');
  if ((item.verifies || item.legacyVerify) && result.outcome === 'pass' && result.findings?.length) throw new Error('Report open verification findings as fail or partial');
  if (item.attempt?.reportRequired && !result.tasks.length && !result.evidence.length && !result.artifacts?.length &&
    !result.findings?.length && result.outcome !== 'fail' && result.outcome !== 'partial') {
    throw new Error('Provide evidence for completed work');
  }
  if ((item.verifies || item.requireAcceptance || item.legacyVerify) && result.outcome === 'pass' && !result.evidence.length && !result.artifacts?.length) throw new Error('Verification needs evidence');
}
