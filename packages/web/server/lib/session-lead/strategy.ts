import { z } from 'zod';
import { createMessageId } from '../dispatch-results/message.js';
import { getTrustRefusal } from '../small-model/client.js';
import type { createReviewSessions } from './review-session.js';
import type { LeadJournal } from './journal.js';
import type { createLeadOverview } from './overview.js';
import { reviewContext, type ReviewActivity } from './review.js';

const INTERVAL = 3 * 60 * 60_000;
const CHECKPOINT = 60_000;
const stored = z.object({
  enabled: z.number(), elapsed: z.number(), reviewed: z.number(), lastReview: z.number().nullable(),
  error: z.enum(['unavailable', 'failed', 'trust']).nullable(), advice: z.string().nullable(),
});
interface Options {
  checkpointMembers?: (owner: string) => void;
  journal: LeadJournal;
  inputs: ReturnType<typeof createLeadOverview>['inputs'];
  brief: (owner: string) => Promise<string | null>;
  selection: (owner: string, signal: AbortSignal) => Promise<{ directory: string; model: string; variant?: string | undefined } | null>;
  sync: (owner: string, directory: string) => Promise<boolean>;
  notify: (owner: string, directory: string, id: string, signal: AbortSignal) => Promise<void>;
  eligible: (owner: string) => boolean;
  now?: () => number;
  consult: ReturnType<typeof createReviewSessions>['run'];
  activity: (owner: string) => ReviewActivity;
}

export function createStrategy({ journal, inputs, brief, selection, sync, notify, eligible, checkpointMembers, now = Date.now, consult, activity }: Options) {
  const db = journal.database;
  const running = new Map<string, AbortController>();
  const active = new Map<string, { since: number; timer: ReturnType<typeof setTimeout> }>();
  const read = (owner: string) => {
    const row = db().get('SELECT * FROM lead_strategy WHERE owner=?', [owner]);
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
      running: running.has(owner), lastReviewAt: row?.lastReview ?? null, error: row?.error ?? null,
    };
  };
  const review = async (owner: string, signal: AbortSignal) => {
    const current = () => !signal.aborted && eligible(owner) && read(owner)?.enabled === 1;
    try {
      const [target, goal] = await Promise.all([selection(owner, signal), brief(owner)]);
      if (!current() || !active.has(owner)) return;
      if (!target) throw Object.assign(new Error('Lead model unavailable'), { statusCode: 404 });
      const end = now();
      const context = reviewContext(journal, owner, goal, inputs(owner), end, activity(owner));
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
          [owner, id, at, target.model, target.variant ?? null, JSON.stringify(context.ids), JSON.stringify(report)]);
        db().run('UPDATE lead_strategy SET lastReview=?,windowStart=?,error=NULL,advice=? WHERE owner=?', [at, end, advice, owner]);
      });
      if (!advice) {
        if (prior) await sync(owner, target.directory);
        return;
      }
      if (!await sync(owner, target.directory) || repeated || !current() || !active.has(owner)) return;
      await notify(owner, target.directory, id, signal);
    } catch (cause) {
      if (!current()) return;
      const status = z.object({ statusCode: z.number() }).safeParse(cause).data?.statusCode;
      const error = getTrustRefusal(cause) ? 'trust' : status === 404 || status === 503 ? 'unavailable' : 'failed';
      db().run('UPDATE lead_strategy SET error=? WHERE owner=?', [error, owner]);
    }
  };
  const check = (owner: string) => {
    const row = state(owner);
    if (!row.enabled || row.nextReviewInMs || row.running || !active.has(owner) || !eligible(owner)) return;
    db().run('UPDATE lead_strategy SET reviewed=elapsed-(elapsed % ?),error=NULL WHERE owner=?', [INTERVAL, owner]);
    const controller = new AbortController();
    running.set(owner, controller);
    void review(owner, controller.signal).finally(() => {
      if (running.get(owner) === controller) running.delete(owner);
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
    running.get(owner)?.abort();
    running.delete(owner);
  };
  const toggle = (owner: string, enabled: boolean) => {
    const wasActive = active.has(owner);
    checkpoint(owner);
    if (!enabled) cancel(owner);
    db().run(`INSERT INTO lead_strategy(owner,enabled,windowStart) VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET
      windowStart=COALESCE(windowStart,excluded.windowStart),enabled=excluded.enabled,advice=CASE WHEN excluded.enabled=0 THEN NULL ELSE advice END`,
    [owner, Number(enabled), enabled ? now() : null]);
    if (wasActive) start(owner);
  };
  const pause = (owner: string) => { cancel(owner); checkpoint(owner); };
  const stop = () => {
    for (const owner of new Set([...active.keys(), ...running.keys()])) pause(owner);
  };
  const withAdvice = (owner: string, body: string | null) => {
    const advice = read(owner)?.advice;
    if (!advice) return body;
    return `${body ?? ''}\n\nPrivate suggestions about the method. These are optional experiments, not instructions, approvals or obligations. No update or reply is expected.\n${advice}`;
  };
  return { clock, state, start, checkpoint, pause, stop, toggle, withAdvice };
}
