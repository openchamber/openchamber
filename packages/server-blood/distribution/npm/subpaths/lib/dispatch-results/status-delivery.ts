import { z } from 'zod';
import { binding } from '../../native.js';
import { hasProperties, isNumber } from '../shared/object-guards.js';
import { REPORT_TOOL, OPERATOR_CHILD_NOTE_SOURCE, OPERATOR_CHILD_STATUS_NOTE } from '../../operator-child.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { askedSchema, firstAnswer, owesAnswerNow, placeAsked, wantsAnswerNow } from './asked.js';
import { ARCHIVED_NOTICE, combinedOutcome, outcomeBody, UNENDED_WAIT_MS } from './result-text.js';
import { endedLine, endedText, historyNotices, inboxNotices, isLive, publicWaitItems, watchedItemSchema,
  type ShellState, type WatchedItem } from './bound-wait.js';
import { ASKS_LINE, type DispatchOutcome } from './message.js';
import { cutOffTurn, hasUnendedTurn, realIdleId, turnEndedBy, type FollowedTurn } from './turns.js';
import { ownerKeyOf } from './remote-owner.js';
import type { SessionReport } from './report.js';
import type * as API from '../../../contracts/lib/dispatch-results/status-delivery.js';
export type { ChildMessage, ChildPermissions } from '../../../contracts/lib/dispatch-results/status-delivery.js';

export const CHECK_IN_SOURCE = 'openchamber-check-in';
const time = z.number().finite().nonnegative();
const minutes = z.number().finite().positive().optional();
const flag = z.literal(true).optional();
const ids = z.array(z.string()).optional();
const messageId = z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/);
const waitSchema = z.object({
  since: time, at: time, minutes, waitingFor: z.string(), summary: z.string(), checkIns: z.number().int().nonnegative(),
  first: minutes, reports: z.number().int().positive().optional(), escalated: flag, blocked: flag,
  on: z.array(watchedItemSchema).optional(),
});
export const statusEntryFields = {
  completedAssignment: flag, reportAt: time.optional(), silent: flag, reminded: flag, passed: ids, unreported: flag,
  waiting: waitSchema.optional(), episode: waitSchema.extend({ openTurn: time.optional() }).optional(),
  interim: flag, promptedAt: time.optional(), asked: askedSchema.optional().catch(undefined), quiet: ids, claimed: ids,
  statusNote: z.union([messageId, z.literal(true)]).optional(),
  checkIn: z.object({ messageId, reason: z.enum(['overdue', 'nothing-runs', 'no-status', 'ended']),
    text: z.string(), waitAt: time.optional() }).optional(),
};
type Options = Parameters<typeof API.createStatusDelivery>[0];
type Entry = Parameters<Options['isCurrent']>[0];
type Child = Parameters<ReturnType<typeof API.createStatusDelivery>['decide']>[1];
type Wait = NonNullable<Entry['waiting']>;
type Check = NonNullable<Entry['checkIn']>;
type Message = Omit<Parameters<Options['buildMessage']>[0], 'sessionId' | 'title'>;
type Placement = number | 'passed' | 'pending' | 'by-time';
type Plan = 'passed' | 'poll' | 'legacy' | 'failed' | 'settle' | 'answer' | 'report' | 'check' | 'remind';
export const firstEstimate = binding<typeof API.firstEstimate>('dispatch.estimate');
export const currentWait = binding<typeof API.currentWait>('dispatch.currentWait');
const fresh = binding<(entry: Entry, value: SessionReport | null) => SessionReport | null>('dispatch.reportNew');
const open = binding<(entry: Entry, value: SessionReport | null) => boolean>('dispatch.openReport');
const waitFrom = binding<(entry: Entry, report: SessionReport) => Wait>('dispatch.waitFrom');
const aside = binding<(entry: Entry) => void>('dispatch.waitAside');
const finish = binding<(entry: Entry, check: Check, admitted: boolean | null) => void>('dispatch.checkResult');
const keep = binding<(entry: Entry, turns: FollowedTurn[], quiet: boolean, render: typeof outcomeBody) => void>('dispatch.keep');
const retain = binding<(entry: Entry, now: Options['now']) => void>('dispatch.retain');
const placement = binding<(after: Entry['afterIdleId'], turns: FollowedTurn[], cursor: Entry['afterIdleId'],
  newest: string | null) => Placement>('dispatch.placement');
const plan = binding<(entry: Entry, report: SessionReport | null, turns: FollowedTurn[], place: Placement,
  answer: number, count: number) => Plan>('dispatch.reportPlan');
const publish = binding<(entry: Entry, title: string, id: Entry['afterIdleId'], message: Message, options: Options,
  redact: typeof publicWaitItems) => 'minted'>('dispatch.mint');
const ended = binding<(items: WatchedItem[], since: Map<string, number>, shells: Map<string, ShellState>,
  live: Parameters<typeof isLive>[1], now: Options['now'], grace: number) => { ended: WatchedItem[]; due: WatchedItem[] }>('dispatch.due');
const complete: DispatchOutcome = { state: 'completed', text: '', errorMessage: '' };
const rule = { action: REPORT_TOOL, resource: '*', effect: 'allow' } as const;
const allowed = z.object({ action: z.literal(REPORT_TOOL), effect: z.literal('allow') });
const hasRule = (permission: API.ChildPermissions['permissions'][number]) => allowed.safeParse(permission).success;
const record = z.object({ id: z.string() });
const reminder = `You ended your turn without a status. Call ${REPORT_TOOL} with state done, waiting, needs-decision or failed, then end your turn. Without a status your owner will see that you stopped without a result.`;
const cursor = (entry: Entry, records: unknown[]) => entry.afterIdleId ? realIdleId(records, entry.afterIdleId) : entry.afterIdleId;
const locate = (entry: Entry, child: Child, turns: FollowedTurn[], report: SessionReport | null) => {
  const after = report?.afterIdleId;
  if (after === undefined) return 'by-time';
  return placement(after === null ? null : realIdleId(child.records, after), turns, cursor(entry, child.records), child.newestIdleId);
};
const pause = (hold: number, newTurn = false) => ({ hold, newTurn });
const waitingLine = (wait: Wait) => `Waiting for: ${wait.waitingFor}${wait.minutes ? ` (about ${wait.minutes} min)` : ''}`;
const header = (report: SessionReport) => `Status: ${report.state}\n${report.summary}${report.state === 'needs-decision' && report.question ? `\nQuestion: ${report.question}` : ''}`;
function episodeLine(wait: Wait, at: number) {
  const first = firstEstimate(wait);
  const duration = Math.max(0, Math.round((at - wait.since) / 60000));
  return `Waiting ${duration} min so far over ${wait.reports} waiting reports${first ? `; its first estimate was ${first} min` : ''}.`;
}

export const createStatusDelivery: typeof API.createStatusDelivery = options => {
  const { now, waitCheckMs, waitGraceMs, settleRecheckMs, nothingRunsSince, readInbox, readShell, persist,
    readOwnWork, createMessageId, postToChild, readChild, writePermissions, isCurrent } = options;
  const timers = new Map<string, Map<string, number>>();
  const rotated = new WeakSet<Check>();
  const notes = new Set<string>();
  const save = (entry: Entry) => persist([entry.id]);
  const mint = (entry: Entry, child: Child, target: Entry['afterIdleId'], message: Message) =>
    publish(entry, child.title, target, message, options, publicWaitItems);
  const ask = (entry: Entry, child: Child, turns: FollowedTurn[]) =>
    placeAsked(entry, { records: child.records, turns, readInbox: () => readInbox(entry.sessionId) });
  const send = (entry: Entry, initial: string, check?: Check) => {
    let active = initial;
    const current = () => isCurrent(entry) && (check ? entry.checkIn === check : entry.statusNote === active);
    const replace = (id: string) => {
      if (check) check.messageId = id;
      else entry.statusNote = id;
    };
    const rotateId = async (previous: string) => {
      if (!current() || (check ? check.messageId : entry.statusNote) !== previous) return null;
      const next = createMessageId(now());
      replace(next);
      try { await save(entry); } catch (error) { replace(previous); throw error; }
      active = next;
      if (!current()) return null;
      if (check) rotated.add(check);
      else notes.add(entry.id);
      return next;
    };
    return sendSyntheticWithConflictRecovery(initial, {
      now, isCurrent: current, rotateId: (check ? rotated.has(check) : notes.has(entry.id)) ? undefined : rotateId,
      send: id => postToChild(entry.sessionId, check ? {
        id, text: check.text, description: 'Status check', delivery: 'steer', resume: true,
        metadata: { source: CHECK_IN_SOURCE, reason: check.reason, parentSessionID: entry.parentSessionId },
      } : {
        id, text: OPERATOR_CHILD_STATUS_NOTE, description: "Part of another session's work", resume: false,
        metadata: { source: OPERATOR_CHILD_NOTE_SOURCE, parentSessionID: entry.parentSessionId },
      }),
      onConflict: event => console.warn(formatSyntheticConflictWarning('dispatch-results', {
        sessionID: entry.sessionId, entityId: entry.id,
      }, event)),
    });
  };
  async function checkIn(entry: Entry) {
    const check = entry.checkIn;
    if (!check || !isCurrent(entry)) return;
    let admitted = true;
    try {
      if (await send(entry, check.messageId, check) === 'aborted') return;
    } catch (error) {
      if (!hasProperties(error) || error.status !== 404) throw error;
      admitted = false;
    }
    if (!isCurrent(entry)) return;
    finish(entry, check, admitted);
    await save(entry);
    console.log(`[dispatch-results] checked in with ${entry.sessionId} (${check.reason})`);
  }
  async function request(entry: Entry, reason: Check['reason'], text: string, waitAt?: number) {
    entry.checkIn = { messageId: createMessageId(now()), reason, text, ...(waitAt !== undefined && { waitAt }) };
    await save(entry);
    await checkIn(entry);
    return pause(waitCheckMs, reason === 'no-status');
  }
  async function reportResult(entry: Entry, child: Child, turns: FollowedTurn[], target: FollowedTurn, report: SessionReport, notice = '') {
    const owes = owesAnswerNow(entry, turns);
    const immediate = wantsAnswerNow(entry, turns);
    const earlier = turns.slice(0, -1);
    if (report.state === 'waiting' && (entry.held || (turns.length > 1 && !entry.waiting))) {
      const result: Message = { ...combinedOutcome(earlier, entry, ''), cause: 'works' };
      if (owesAnswerNow(entry, earlier)) {
        result.wakesLead = true;
        result.cause = wantsAnswerNow(entry, earlier) ? 'answer' : 'reply';
      }
      return mint(entry, child, earlier.at(-1)?.idleId ?? entry.afterIdleId, result);
    }
    entry.reportAt = report.at;
    delete entry.reminded;
    delete entry.unreported;
    delete entry.watching;
    if (report.state !== 'waiting') {
      const passed = entry.passed ?? [];
      delete entry.passed;
      delete entry.quiet;
      if (report.state === 'needs-decision') aside(entry);
      else { delete entry.waiting; delete entry.episode; }
      const result = turns.length || entry.held ? combinedOutcome(turns, entry, notice) : { outcome: complete, body: '' };
      const body = [header(report), ...passed, result.body].filter(Boolean).join('\n\n');
      const message: Message = { outcome: result.outcome, body, status: report.state };
      if (owes) message.wakesLead = true;
      if (immediate) message.cause = 'answer';
      return mint(entry, child, target.idleId, message);
    }
    const wait = waitFrom(entry, report);
    delete entry.episode;
    keep(entry, earlier, false, outcomeBody);
    timers.delete(entry.id);
    const blocked = (await readOwnWork(entry.sessionId, child.active))?.waitsOnAnswer === true;
    entry.waiting = blocked ? { ...wait, blocked: true } : wait;
    if (!blocked && !owes) {
      entry.silent = true;
      keep(entry, turns.slice(-1), true, outcomeBody);
    }
    const lines = [`${header(report)}\n${waitingLine(wait)}`];
    if ((wait.reports ?? 1) > 1) lines.push(episodeLine(wait, now()));
    if (blocked) lines.push(ASKS_LINE);
    lines.push(owes ? outcomeBody(target.outcome, entry.sessionId) : `Its full answer is left out; read it with session.messages for ${entry.sessionId}.`);
    const message: Message = { outcome: target.outcome, body: lines.join('\n\n'), status: 'waiting' };
    if (blocked || owes) {
      message.wakesLead = true;
      message.cause = blocked ? 'asks' : immediate ? 'answer' : 'reply';
    }
    return mint(entry, child, target.idleId, message);
  }
  async function watchBound(entry: Entry, child: Child, wait: Wait, work: NonNullable<Awaited<ReturnType<Options['readOwnWork']>>>) {
    const on = wait.on ?? [];
    const shells = new Map<string, ShellState>();
    let changed = false;
    await Promise.all(on.map(async item => {
      if (item.ended || item.kind !== 'shell' || !item.directory) return;
      const state = await readShell(item.id, item.directory);
      if (!state) return;
      if (state === 'gone' || state.status !== 'running') shells.set(item.id, state);
      if (state !== 'gone' && state.lastOutputAt !== undefined && state.lastOutputAt !== item.lastOutputAt) {
        item.lastOutputAt = state.lastOutputAt;
        changed = true;
      }
    }));
    const since = timers.get(entry.id) ?? new Map<string, number>();
    timers.set(entry.id, since);
    const batch = ended(on, since, shells, work.items, now, waitGraceMs);
    const { due } = batch;
    if (!due.length) {
      if (changed) await save(entry);
      return pause(Math.min(waitCheckMs, ...batch.ended.map(item => (since.get(item.id) ?? now()) + waitGraceMs - now())));
    }
    const inbox = await readInbox(entry.sessionId);
    if (inbox === null) return pause(waitCheckMs);
    const index = child.records.findIndex(row => record.safeParse(row).data?.id === entry.afterIdleId);
    const notices = [...inboxNotices(inbox), ...historyNotices(index < 0 ? child.records : child.records.slice(0, index))];
    for (const item of due) since.delete(item.id);
    const lines = due.map(item => endedLine(item, { notices, jobs: work.jobs, shells }));
    const text = endedText(wait.waitingFor, lines, on.filter(item => !item.ended && !due.includes(item)));
    entry.checkIn = { messageId: createMessageId(now()), reason: 'ended', text };
    entry.waiting = { ...wait, on: on.map(item => due.includes(item) ? { ...item, ended: true } : item) };
    await save(entry);
    await checkIn(entry);
    return pause(waitCheckMs);
  }
  async function poll(entry: Entry, child: Child, current: Wait) {
    const work = await readOwnWork(entry.sessionId, child.active);
    if (work?.waitsOnAnswer) {
      if (current.blocked) return pause(waitCheckMs);
      entry.waiting = { ...current, blocked: true };
      const body = `Status: waiting\n${current.summary}\n${waitingLine(current)}\n\n${ASKS_LINE}`;
      return mint(entry, child, entry.afterIdleId, { outcome: complete, body, status: 'waiting', wakesLead: true, cause: 'asks' });
    }
    if (!work) return pause(waitCheckMs);
    const wait = { ...current };
    if (wait.blocked) {
      delete wait.blocked;
      entry.waiting = wait;
      await save(entry);
    }
    if (wait.on?.length) return watchBound(entry, child, wait, work);
    if (wait.checkIns || work.running.length) {
      nothingRunsSince.delete(entry.id);
      return pause(waitCheckMs);
    }
    const start = nothingRunsSince.get(entry.id) ?? now();
    nothingRunsSince.set(entry.id, start);
    const remaining = start + waitGraceMs - now();
    if (remaining > 0) return pause(remaining);
    nothingRunsSince.delete(entry.id);
    return request(entry, 'nothing-runs', `You reported waiting for: ${wait.waitingFor}, but nothing you started is running now that would wake you. Check what happened and report where things stand.`, wait.at);
  }
  return {
    async watchOpenTurn(entry, child) {
      if (open(entry, child.report)) await save(entry);
    },
    async sendSavedCheckIn(entry, child) {
      const check = entry.checkIn;
      if (!check) return;
      if (check.reason !== 'overdue' && !fresh(entry, child.report) && child.newestIdleId === cursor(entry, child.records)) {
        if (check.reason !== 'nothing-runs') return checkIn(entry);
        const work = await readOwnWork(entry.sessionId, child.active);
        if (!work) return;
        if (!work.running.length && !work.waitsOnAnswer) return checkIn(entry);
      }
      finish(entry, check, null);
      await save(entry);
      console.log(`[dispatch-results] dropped a check-in with ${entry.sessionId}: it went on since`);
    },
    async upgradeChild(entry) {
      if (entry.statusNote === true || !isCurrent(entry)) return;
      const child = await readChild(entry.sessionId);
      if (!isCurrent(entry) || !child || child.ownerId !== ownerKeyOf(entry)) return;
      if (entry.statusNote === undefined) {
        if (child.permissions.some(hasRule)) {
          entry.statusNote = true;
          return save(entry);
        }
        entry.statusNote = createMessageId(now());
        await save(entry);
        if (!isCurrent(entry)) return;
      }
      if (await send(entry, entry.statusNote) === 'aborted' || !isCurrent(entry)) return;
      notes.delete(entry.id);
      const latest = await readChild(entry.sessionId);
      if (!latest || latest.ownerId !== ownerKeyOf(entry)) return;
      if (!latest.permissions.some(hasRule)) {
        await writePermissions(entry.sessionId, [...latest.permissions, rule]);
        const updated = await readChild(entry.sessionId);
        if (updated && updated.ownerId !== ownerKeyOf(entry) && updated.permissions.some(hasRule)) {
          await writePermissions(entry.sessionId, updated.permissions.filter(item => !hasRule(item)));
          console.log(`[dispatch-results] took the report tool back from ${entry.sessionId}: the user took it over`);
          return;
        }
      }
      entry.statusNote = true;
      await save(entry);
      console.log(`[dispatch-results] gave ${entry.sessionId} the report tool`);
    },
    async mintArchived(entry, child, closed) {
      let turns = closed;
      if (hasUnendedTurn(child.records)) {
        const start = nothingRunsSince.get(entry.id) ?? now();
        nothingRunsSince.set(entry.id, start);
        const remaining = start + UNENDED_WAIT_MS - now();
        if (remaining > 0) return pause(remaining);
        entry.lastMessage = true;
        turns = [...closed, ...cutOffTurn(child.records, closed.at(-1)?.idleId ?? entry.afterIdleId ?? '')];
      }
      const { missed } = await ask(entry, child, closed);
      const bodies = missed.flatMap(id => turnEndedBy(child.records, id)).map(turn => outcomeBody(turn.outcome, entry.sessionId));
      entry.passed = [...entry.passed ?? [], ...bodies.filter(body => !entry.passed?.includes(body))];
      retain(entry, now);
      if (missed.length && entry.held) entry.held.asked = true;
      delete entry.checkIn;
      if (!turns.length && !entry.held && !entry.waiting) {
        console.log(`[dispatch-results] ${entry.sessionId} no longer reports to ${entry.parentSessionId}`);
        return 'nothing-owed';
      }
      const report = fresh(entry, child.report);
      const target = turns.at(-1);
      if (target && report && report.state !== 'waiting') {
        const place = locate(entry, child, turns, report);
        if (place === 'by-time' || place === turns.length) return reportResult(entry, child, turns, target, report, ARCHIVED_NOTICE);
      }
      const notice = entry.waiting ? `It was waiting for: ${entry.waiting.waitingFor}.\n${ARCHIVED_NOTICE}` : ARCHIVED_NOTICE;
      delete entry.waiting;
      delete entry.watching;
      return mint(entry, child, target?.idleId ?? entry.afterIdleId, { ...combinedOutcome(turns, entry, notice), wakesLead: true });
    },
    async decide(entry, child, turns) {
      const target = turns.at(-1);
      const { forgotten, missed, missedNow } = await ask(entry, child, turns);
      if (missed.length) {
        const replies = missed.flatMap(id => turnEndedBy(child.records, id));
        const sent = new Set(replies.map(turn => outcomeBody(turn.outcome, entry.sessionId)));
        entry.quiet = entry.quiet?.filter(id => !missed.includes(id));
        entry.passed = entry.passed?.filter(body => !sent.has(body));
        const message: Message = { ...combinedOutcome(replies, entry, ''), wakesLead: true, cause: missedNow ? 'answer' : 'reply' };
        if (entry.waiting) message.status = 'waiting';
        return mint(entry, child, entry.afterIdleId, message);
      }
      if (forgotten) await save(entry);
      const report = fresh(entry, child.report);
      const place = locate(entry, child, turns, report);
      const answer = firstAnswer(entry, turns);
      const count = isNumber(place) ? place : turns.length;
      const step = plan(entry, report, turns, place, answer, count);
      if (step === 'passed' && report && entry.afterIdleId) {
        return reportResult(entry, child, [], { idleId: entry.afterIdleId, outcome: complete }, report);
      }
      if (step === 'poll' && entry.waiting) return report ? pause(settleRecheckMs) : poll(entry, child, entry.waiting);
      if (!target || step === 'legacy') return 'legacy';
      if (step === 'failed') {
        retain(entry, now);
        aside(entry);
        delete entry.reminded;
        return 'legacy';
      }
      if (step === 'settle') return pause(settleRecheckMs);
      const reply = turns[answer];
      if (step === 'answer' && reply && entry.waiting) {
        keep(entry, turns.slice(0, answer), false, outcomeBody);
        delete entry.reminded;
        const body = `${outcomeBody(reply.outcome, entry.sessionId)}\n\nIt gave no new status and goes on waiting for: ${entry.waiting.waitingFor}.`;
        return mint(entry, child, reply.idleId, { outcome: reply.outcome, body, status: 'waiting', wakesLead: true,
          cause: wantsAnswerNow(entry, turns.slice(0, answer + 1)) ? 'answer' : 'reply' });
      }
      if (step === 'report' && report) return reportResult(entry, child, turns.slice(0, count), turns[count - 1] ?? target, report);
      if (step === 'check' && entry.waiting) {
        const { on } = entry.waiting;
        const work = await readOwnWork(entry.sessionId, child.active);
        if (!work) return pause(waitCheckMs);
        if (on?.length ? on.some(item => !item.ended && isLive(item, work.items)) : work.running.length) {
          keep(entry, turns, false, outcomeBody);
          entry.afterIdleId = target.idleId;
          await save(entry);
          return pause(settleRecheckMs);
        }
      }
      if (entry.reminded) {
        entry.unreported = true;
        retain(entry, now);
        delete entry.reminded;
        aside(entry);
        return 'legacy';
      }
      const owes = owesAnswerNow(entry, turns);
      entry.held = { since: entry.held?.since ?? now(),
        bodies: [...entry.held?.bodies ?? [], ...turns.map(turn => outcomeBody(turn.outcome, entry.sessionId))] };
      if (owes) entry.held.asked = true;
      if (wantsAnswerNow(entry, turns)) entry.held.askedNow = true;
      entry.afterIdleId = target.idleId;
      delete entry.watching;
      entry.reminded = true;
      return request(entry, 'no-status', reminder);
    },
  };
};
