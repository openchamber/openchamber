import { z } from 'zod';
import { createMessageId } from '../dispatch-results/message.js';
import { getTrustRefusal } from '../small-model/client.js';
import { sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import type { createReviewSessions } from './review-session.js';
import type { LeadJournal } from './journal.js';
import type { createLeadOverview } from './overview.js';
import { reviewContext, type reviewRecords, type ReviewActivity } from './review.js';

const INTERVAL = 3 * 60 * 60_000;
const CHECKPOINT = 60_000;
const pendingAdvice = z.object({ reviewId: z.string(), recommendations: z.array(z.json()), messageId: z.string().optional() });
const stored = z.object({
  enabled: z.number(), elapsed: z.number(), reviewed: z.number(), lastReview: z.number().nullable(),
  error: z.enum(['unavailable', 'failed', 'trust']).nullable(), advice: z.string().nullable(),
  reason: z.enum(['brief', 'delivery', 'no-response']).nullable(), pending: z.string().nullable(),
});
interface Options {
  checkpointMembers?: (owner: string) => void;
  journal: LeadJournal;
  inputs: ReturnType<typeof createLeadOverview>['inputs'];
  brief: (owner: string) => Promise<string | null>;
  selection: (owner: string, signal: AbortSignal) => Promise<{
    directory: string; model: string; variant?: string | undefined; records: Awaited<ReturnType<typeof reviewRecords>>;
  } | null>;
  changed?: (owner: string) => void;
  notify: (owner: string, id: string, advice: string, reviewId: string, signal: AbortSignal) => Promise<void>;
  eligible: (owner: string) => boolean;
  now?: () => number;
  consult: ReturnType<typeof createReviewSessions>['run'];
  activity: (owner: string) => ReviewActivity;
}

export function createStrategy({ journal, inputs, brief, selection, notify, eligible, checkpointMembers, now = Date.now, consult, activity, changed }: Options) {
  const db = journal.database;
  const running = new Map<string, AbortController>();
  const reviewing = new Set<string>();
  const retry = new Map<string, ReturnType<typeof setTimeout>>();
  const active = new Map<string, { since: number; timer: ReturnType<typeof setTimeout> }>();
  const read = (owner: string) => {
    const row = db().get(`SELECT s.*,r.pending,r.reason FROM lead_strategy s
      LEFT JOIN lead_review_status r ON r.owner=s.owner WHERE s.owner=?`, [owner]);
    return row ? stored.parse(row) : null;
  };
  const delta = (owner: string) => Math.max(0, now() - (active.get(owner)?.since ?? now()));
  const clock = (owner: string) => ({
    active: active.has(owner),
    activeMs: z.number().parse(db().get('SELECT elapsed FROM lead_clocks WHERE owner=?', [owner])?.elapsed ?? 0) + delta(owner),
  });
  const state = (owner: string) => {
    const row = read(owner);
    const enabled = row?.enabled === 1;
    const activeMs = (row?.elapsed ?? 0) + (enabled ? delta(owner) : 0);
    return {
      enabled, activeMs, nextReviewInMs: Math.max(0, (row?.reviewed ?? 0) + INTERVAL - activeMs),
      running: reviewing.has(owner), lastReviewAt: row?.lastReview ?? null, error: row?.error ?? null,
      reason: row?.reason ?? undefined,
    };
  };
  const review = async (owner: string, signal: AbortSignal, pending: string | null) => {
    const current = () => !signal.aborted && eligible(owner) && read(owner)?.enabled === 1;
    const deliver = async (staged: string) => {
      const { messageId, ...payload } = pendingAdvice.parse(JSON.parse(staged));
      const advice = JSON.stringify(payload);
      let expected = staged;
      const isCurrent = () => current() && read(owner)?.pending === expected;
      const outcome = await sendSyntheticWithConflictRecovery(messageId ?? payload.reviewId, {
        isCurrent,
        send: id => notify(owner, id, advice, payload.reviewId, signal),
        rotateId: messageId ? undefined : async () => {
          const replacement = createMessageId(now());
          const next = JSON.stringify({ ...payload, messageId: replacement });
          db().run('UPDATE lead_review_status SET pending=? WHERE owner=? AND pending=?', [next, owner, expected]);
          expected = next;
          return replacement;
        },
      });
      if (outcome === 'aborted' || !isCurrent()) return;
      db().transaction(() => {
        db().run('UPDATE lead_strategy SET advice=?,error=NULL WHERE owner=?', [advice, owner]);
        db().run('UPDATE lead_review_status SET pending=NULL,reason=NULL WHERE owner=?', [owner]);
      });
    };
    try {
      if (pending) return await deliver(pending);
      const goal = await brief(owner);
      if (!current() || !active.has(owner)) return;
      if (!goal?.trim()) {
        if (read(owner)?.reason !== 'brief') db().transaction(() => {
          db().run('UPDATE lead_strategy SET error=NULL WHERE owner=?', [owner]);
          db().run("INSERT OR REPLACE INTO lead_review_status(owner,reason) VALUES(?,'brief')", [owner]);
        });
        return;
      }
      const selected = await selection(owner, signal);
      if (!current() || !active.has(owner)) return;
      if (!selected) throw Object.assign(new Error('Lead model unavailable'), { statusCode: 404 });
      const { records, ...target } = selected;
      const end = now();
      const context = reviewContext(journal, owner, goal, inputs(owner), end, activity(owner), records);
      db().transaction(() => {
        const elapsed = state(owner).activeMs;
        db().run('UPDATE lead_strategy SET reviewed=?,error=NULL WHERE owner=?', [elapsed - elapsed % INTERVAL, owner]);
        db().run('INSERT OR REPLACE INTO lead_review_status(owner) VALUES(?)', [owner]);
      });
      reviewing.add(owner);
      changed?.(owner);
      const result = await consult(target, context, signal);
      if (!current()) return;
      const report = context.accept(result);
      const prior = read(owner)?.advice;
      const repeated = prior && JSON.stringify(z.object({ recommendations: z.array(z.json()) }).parse(JSON.parse(prior)).recommendations)
        === JSON.stringify(report.recommendations);
      const at = now();
      const id = createMessageId(at);
      const advice = report.recommendations.length ? JSON.stringify({ reviewId: id, recommendations: report.recommendations }) : null;
      db().transaction(() => {
        db().run('INSERT INTO lead_reviews(owner,id,at,model,variant,evidence,body) VALUES(?,?,?,?,?,?,?)',
          [owner, id, at, target.model, target.variant ?? null, JSON.stringify(context.evidence(report)), JSON.stringify(report)]);
        db().run('UPDATE lead_strategy SET lastReview=?,windowStart=?,error=NULL,advice=? WHERE owner=?', [at, end, advice ? prior ?? null : null, owner]);
        if (advice && !repeated) db().run('UPDATE lead_review_status SET pending=? WHERE owner=?', [advice, owner]);
      });
      if (!advice || repeated) return;
      await deliver(advice);
    } catch (cause) {
      if (!current()) return;
      const status = z.object({ statusCode: z.number() }).safeParse(cause).data?.statusCode;
      const error = getTrustRefusal(cause) ? 'trust' : status === 404 || status === 503 ? 'unavailable' : 'failed';
      const waiting = read(owner)?.pending;
      const reason = waiting ? 'delivery' : cause instanceof Error && cause.name === 'ReviewNoResponse' ? 'no-response' : null;
      db().transaction(() => {
        db().run('UPDATE lead_strategy SET error=? WHERE owner=?', [error, owner]);
        db().run('INSERT INTO lead_review_status(owner,reason) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET reason=excluded.reason', [owner, reason]);
      });
      if (waiting) {
        const timer = setTimeout(() => { retry.delete(owner); check(owner); }, CHECKPOINT);
        timer.unref?.();
        retry.set(owner, timer);
      }
    }
  };
  const check = (owner: string) => {
    const row = state(owner);
    if (!row.enabled || running.has(owner) || !eligible(owner)) return;
    const pending = read(owner)?.pending ?? null;
    if (!pending && (row.nextReviewInMs || !active.has(owner))) return;
    clearTimeout(retry.get(owner));
    retry.delete(owner);
    const controller = new AbortController();
    running.set(owner, controller);
    void review(owner, controller.signal, pending).finally(() => {
      if (running.get(owner) !== controller) return;
      running.delete(owner);
      const finished = reviewing.delete(owner);
      const after = state(owner);
      if (finished || row.reason !== after.reason || row.error !== after.error) changed?.(owner);
      if (pending && !after.error && !after.nextReviewInMs) check(owner);
    }).catch(() => console.warn('[session-lead] Could not store review outcome'));
  };
  const checkpoint = (owner: string) => {
    const previous = active.get(owner);
    if (!previous) return;
    clearTimeout(previous.timer);
    const elapsed = delta(owner);
    db().transaction(() => {
      checkpointMembers?.(owner);
      db().run('INSERT INTO lead_clocks(owner,elapsed) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET elapsed=elapsed+excluded.elapsed', [owner, elapsed]);
      db().run('UPDATE lead_strategy SET elapsed=elapsed+? WHERE owner=? AND enabled=1', [elapsed, owner]);
    });
    active.delete(owner);
  };
  const start = (owner: string) => {
    if (active.has(owner) || !eligible(owner)) return;
    const row = state(owner);
    const delay = row.enabled && row.nextReviewInMs ? Math.min(CHECKPOINT, row.nextReviewInMs) : CHECKPOINT;
    const timer = setTimeout(() => {
      try {
        checkpoint(owner);
        start(owner);
      } catch {
        console.warn('[session-lead] Could not checkpoint active time');
      }
    }, delay);
    timer.unref?.();
    active.set(owner, { since: now(), timer });
    check(owner);
  };
  const cancel = (owner: string) => {
    clearTimeout(retry.get(owner));
    retry.delete(owner);
    reviewing.delete(owner);
    running.get(owner)?.abort();
    running.delete(owner);
  };
  const toggle = (owner: string, enabled: boolean) => {
    const wasActive = active.has(owner);
    checkpoint(owner);
    if (!enabled) {
      cancel(owner);
      db().run('DELETE FROM lead_review_status WHERE owner=?', [owner]);
    }
    db().run(`INSERT INTO lead_strategy(owner,enabled,windowStart) VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET
      windowStart=COALESCE(windowStart,excluded.windowStart),enabled=excluded.enabled,error=CASE WHEN excluded.enabled=0 THEN NULL ELSE error END,
      advice=CASE WHEN excluded.enabled=0 THEN NULL ELSE advice END`,
    [owner, Number(enabled), enabled ? now() : null]);
    if (wasActive) start(owner);
    changed?.(owner);
  };
  const pause = (owner: string) => { cancel(owner); checkpoint(owner); };
  const stop = () => {
    for (const owner of new Set([...active.keys(), ...running.keys(), ...retry.keys()])) pause(owner);
  };
  const recover = () => {
    for (const { owner } of db().all('SELECT owner FROM lead_review_status WHERE pending IS NOT NULL')) check(String(owner));
  };
  return { clock, state, start, checkpoint, pause, stop, toggle, recover, check };
}
