import { z } from 'zod';
import { REPORT_TOOL } from '../openchamber-control/actions.js';
import { OPERATOR_CHILD_NOTE_SOURCE, OPERATOR_CHILD_STATUS_NOTE } from '../openchamber-sessions/create-session.js';
import { combinedOutcome, outcomeBody } from './result-text.js';
import { endedLine, endedText, historyNotices, inboxNotices, isLive, watchedItemSchema } from './bound-wait.js';
import type { ShellState } from './bound-wait.js';
import type { OwnWork } from './own-work.js';
import type { SessionReport } from './report.js';
import type { DispatchEntry, DispatchOutcome, DispatchPermissionRule, DispatchResultMessage, FollowedTurn } from './runtime.js';
import { ownerKeyOf } from './remote-owner.js';

export const CHECK_IN_SOURCE = 'openchamber-check-in';
const CHECK_INS_BEFORE_PARENT = 2;
const MINUTE_MS = 60_000;

const time = z.number().finite().nonnegative();

export const statusEntryFields = {
  reportAt: time.optional(),
  silent: z.literal(true).optional(),
  reminded: z.literal(true).optional(),
  unreported: z.literal(true).optional(),
  waiting: z.object({
    since: time,
    at: time,
    minutes: z.number().finite().positive(),
    waitingFor: z.string(),
    summary: z.string(),
    checkIns: z.number().int().nonnegative(),
    asked: z.literal(true).optional(),
    escalated: z.literal(true).optional(),
    blocked: z.literal(true).optional(),
    on: z.array(watchedItemSchema).optional(),
  }).optional(),
  statusNote: z.union([z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/), z.literal(true)]).optional(),
  checkIn: z.object({
    messageId: z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/),
    reason: z.enum(['overdue', 'nothing-runs', 'no-status', 'ended']),
    text: z.string(),
    waitAt: time.optional(),
  }).optional(),
};

type Waiting = NonNullable<DispatchEntry['waiting']>;
type CheckIn = NonNullable<DispatchEntry['checkIn']>;

export interface ChildMessage {
  id: string;
  text: string;
  description: string;
  metadata: { source: typeof CHECK_IN_SOURCE; reason: CheckIn['reason']; parentSessionID: string } | { source: typeof OPERATOR_CHILD_NOTE_SOURCE; parentSessionID: string };
  delivery?: 'steer';
  resume: boolean;
}

export interface ChildPermissions {
  ownerId: string | null;
  permissions: DispatchPermissionRule[];
}

interface WatchedChild {
  title: string;
  active: ReadonlySet<string>;
  report: SessionReport | null;
  newestIdleId: string | null;
  records: unknown[];
}

type ReportPlacement = { turn: number } | 'pending' | 'passed' | 'by-time';

interface StatusDeliveryOptions {
  now: () => number;
  waitCheckMs: number;
  waitGraceMs: number;
  settleRecheckMs: number;
  nothingRunsSince: Map<string, number>;
  readInbox: (sessionId: string) => Promise<unknown[] | null>;
  readShell: (shellId: string, directory: string) => Promise<ShellState | null>;
  persist: (ids: string[]) => Promise<void>;
  readOwnWork: (sessionId: string, active: ReadonlySet<string>) => Promise<OwnWork | null>;
  createMessageId: (now: number) => string;
  buildMessage: (input: { sessionId: string; title: string; outcome: DispatchOutcome; body: string; status?: SessionReport['state']; wakesLead?: true }) => DispatchResultMessage;
  postToChild: (sessionId: string, message: ChildMessage) => Promise<void>;
  readChild: (sessionId: string) => Promise<ChildPermissions | null>;
  writePermissions: (sessionId: string, permissions: DispatchPermissionRule[]) => Promise<void>;
}

const recordIdSchema = z.object({ id: z.string() });

const hasStatus = (value: unknown): value is { status: unknown } =>
  value !== null && (typeof value === 'object' || typeof value === 'function') && 'status' in value;

const COMPLETED: DispatchOutcome = { state: 'completed', text: '', errorMessage: '' };

const REPORT_RULE = { action: REPORT_TOOL, resource: '*', effect: 'allow' } as const;
const reportRuleSchema = z.object({ action: z.literal(REPORT_TOOL), effect: z.literal('allow') });
const isReportRule = (rule: DispatchPermissionRule) => reportRuleSchema.safeParse(rule).success;

const ASKS_LINE = 'Something it runs waits on an answer or an approval right now.';

const unusedReport = (entry: DispatchEntry, report: SessionReport | null) =>
  (report && report.at > Math.max(entry.reportAt ?? 0, entry.dispatchedAt) ? report : null);

const placeReport = (entry: DispatchEntry, report: SessionReport, turns: FollowedTurn[], newestIdleId: string | null): ReportPlacement => {
  const after = report.afterIdleId;
  if (after === undefined) return 'by-time';
  const turn = turns.findIndex((_, index) => (index === 0 ? entry.afterIdleId : turns[index - 1]?.idleId) === after);
  if (turn !== -1) return { turn };
  if (after === newestIdleId) return 'pending';
  return (entry.afterIdleId ?? null) === null ? 'by-time' : 'passed';
};

const REMINDER = `You ended your turn without a status. Call ${REPORT_TOOL} with state done, waiting, needs-decision or failed, then end your turn. If you do not have that tool, end your turn again and your answer goes out as it is.`;

const minutesSince = (from: number, now: number) => Math.max(0, Math.round((now - from) / MINUTE_MS));

export const overdueAfterMs = (minutes: number) => Math.max(minutes * 1.5, minutes + 10) * MINUTE_MS;

const waitingLine = ({ waitingFor, minutes }: Pick<Waiting, 'waitingFor' | 'minutes'>) => `Waiting for: ${waitingFor} (about ${minutes} min)`;

const statusHeader = (report: SessionReport) => [
  `Status: ${report.state}`,
  report.summary,
  ...(report.state === 'needs-decision' && report.question ? [`Question: ${report.question}`] : []),
].join('\n');

const checkInText = (reason: 'overdue' | 'nothing-runs', wait: Waiting, now: number) => (reason === 'overdue'
  ? `You reported waiting for: ${wait.waitingFor}, expected about ${wait.minutes} minutes; ${minutesSince(wait.at, now)} minutes have passed. If that is still how it should be, report waiting again with a new estimate and nothing changes. If the work finished or is no longer needed, stop what you no longer need and report the result.`
  : `You reported waiting for: ${wait.waitingFor}, but nothing you started is running now that would wake you. Check what happened to it and report where things stand.`);

export const createStatusDelivery = ({ now, waitCheckMs, waitGraceMs, settleRecheckMs, nothingRunsSince, readInbox, readShell, persist, readOwnWork, createMessageId, buildMessage, postToChild, readChild, writePermissions }: StatusDeliveryOptions) => {
  const endedSince = new Map<string, Map<string, number>>();
  const shellsChecked = new Set<string>();

  const sendCheckIn = async (entry: DispatchEntry) => {
    const checkIn = entry.checkIn;
    if (!checkIn) return;
    let admitted: boolean;
    try {
      await postToChild(entry.sessionId, {
        id: checkIn.messageId,
        text: checkIn.text,
        description: 'Status check',
        metadata: { source: CHECK_IN_SOURCE, reason: checkIn.reason, parentSessionID: entry.parentSessionId },
        delivery: 'steer',
        resume: true,
      });
      admitted = true;
    } catch (error) {
      if (!hasStatus(error) || (error.status !== 409 && error.status !== 404)) throw error;
      admitted = error.status === 409;
    }
    delete entry.checkIn;
    if (admitted && checkIn.waitAt !== undefined && entry.waiting) entry.waiting = { ...entry.waiting, checkIns: entry.waiting.checkIns + 1 };
    await persist([entry.id]);
    console.log(`[dispatch-results] checked in with ${entry.sessionId} (${checkIn.reason})`);
  };

  const sendSavedCheckIn = async (entry: DispatchEntry, child: Pick<WatchedChild, 'report' | 'newestIdleId'>) => {
    const { checkIn } = entry;
    if (!checkIn) return;
    if (!unusedReport(entry, child.report) && child.newestIdleId === entry.afterIdleId) return sendCheckIn(entry);
    if (checkIn.waitAt !== undefined && entry.waiting) entry.waiting = { ...entry.waiting, at: checkIn.waitAt };
    delete entry.checkIn;
    await persist([entry.id]);
    console.log(`[dispatch-results] dropped a check-in with ${entry.sessionId}: it went on since`);
  };

  const upgradeChild = async (entry: DispatchEntry) => {
    if (entry.statusNote === true) return;
    const current = await readChild(entry.sessionId);
    if (!current || current.ownerId !== ownerKeyOf(entry)) return;
    if (current.permissions.some(isReportRule) && entry.statusNote === undefined) {
      entry.statusNote = true;
      return persist([entry.id]);
    }
    if (entry.statusNote === undefined) {
      entry.statusNote = createMessageId(now());
      await persist([entry.id]);
    }
    try {
      await postToChild(entry.sessionId, {
        id: entry.statusNote, text: OPERATOR_CHILD_STATUS_NOTE, description: "Part of another session's work",
        metadata: { source: OPERATOR_CHILD_NOTE_SOURCE, parentSessionID: entry.parentSessionId }, resume: false,
      });
    } catch (error) {
      if (!hasStatus(error) || error.status !== 409) throw error;
    }
    const fresh = await readChild(entry.sessionId);
    if (!fresh || fresh.ownerId !== ownerKeyOf(entry)) return;
    if (!fresh.permissions.some(isReportRule)) {
      await writePermissions(entry.sessionId, [...fresh.permissions, REPORT_RULE]);
      const after = await readChild(entry.sessionId);
      if (after && after.ownerId !== ownerKeyOf(entry) && after.permissions.some(isReportRule)) {
        await writePermissions(entry.sessionId, after.permissions.filter((rule) => !isReportRule(rule)));
        console.log(`[dispatch-results] took the report tool back from ${entry.sessionId}: the user took it over`);
        return;
      }
    }
    entry.statusNote = true;
    await persist([entry.id]);
    console.log(`[dispatch-results] gave ${entry.sessionId} the report tool`);
  };

  const mintForParent = async (entry: DispatchEntry, title: string, target: string | null | undefined, message: { outcome: DispatchOutcome; body: string; status?: SessionReport['state']; wakesLead?: true }) => {
    entry.messageId = createMessageId(now());
    if (target) entry.targetIdleId = target;
    entry.outgoing = buildMessage({ sessionId: entry.sessionId, title, ...message });
    await persist([entry.id]);
    return 'minted' as const;
  };

  const deliverReported = async (entry: DispatchEntry, child: WatchedChild, turns: FollowedTurn[], target: FollowedTurn, report: SessionReport) => {
    if (report.state === 'waiting' && (turns.length > 1 || entry.held)) {
      const earlier = turns.slice(0, -1);
      return mintForParent(entry, child.title, earlier.at(-1)?.idleId ?? entry.afterIdleId, combinedOutcome(earlier, entry, ''));
    }
    entry.reportAt = report.at;
    delete entry.reminded;
    delete entry.unreported;
    delete entry.watching;
    if (report.state !== 'waiting') {
      delete entry.waiting;
      const { outcome, body } = turns.length > 0 || entry.held ? combinedOutcome(turns, entry, '') : { outcome: COMPLETED, body: '' };
      return mintForParent(entry, child.title, target.idleId, { outcome, body: [statusHeader(report), body].filter(Boolean).join('\n\n'), status: report.state });
    }
    const wait: Waiting = {
      since: entry.waiting?.since ?? report.at,
      at: report.at,
      minutes: report.minutes ?? 30,
      waitingFor: report.waitingFor ?? 'its own work',
      summary: report.summary,
      checkIns: entry.waiting?.escalated ? 0 : entry.waiting?.checkIns ?? 0,
    };
    if (report.waitingOn) wait.on = report.waitingOn;
    endedSince.delete(entry.id);
    const asks = (await readOwnWork(entry.sessionId, child.active))?.waitsOnAnswer === true;
    entry.waiting = asks ? { ...wait, blocked: true } : wait;
    if (!asks) entry.silent = true;
    const body = [
      `${statusHeader(report)}\n${waitingLine(wait)}`,
      ...(asks ? [ASKS_LINE] : []),
      `Its full answer is left out; read it with session.messages for ${entry.sessionId}.`,
    ].join('\n\n');
    const note: Parameters<typeof mintForParent>[3] = { outcome: target.outcome, body, status: 'waiting' };
    if (asks) note.wakesLead = true;
    return mintForParent(entry, child.title, target.idleId, note);
  };

  const remind = async (entry: DispatchEntry, turns: FollowedTurn[], target: FollowedTurn) => {
    entry.held = {
      since: entry.held?.since ?? now(),
      bodies: [...(entry.held?.bodies ?? []), ...turns.map((turn) => outcomeBody(turn.outcome, entry.sessionId))],
    };
    entry.afterIdleId = target.idleId;
    delete entry.watching;
    entry.reminded = true;
    entry.checkIn = { messageId: createMessageId(now()), reason: 'no-status', text: REMINDER };
    await persist([entry.id]);
    await sendCheckIn(entry);
    return { hold: waitCheckMs, newTurn: true };
  };

  const tellEnded = async (entry: DispatchEntry, child: WatchedChild, wait: Waiting, work: OwnWork) => {
    const on = wait.on ?? [];
    const shells = new Map<string, ShellState>();
    if (!shellsChecked.has(entry.id)) {
      let unknown = false;
      for (const item of on) {
        if (item.ended || item.kind !== 'shell' || !item.directory || !isLive(item, work.items)) continue;
        const state = await readShell(item.id, item.directory);
        if (state === null) unknown = true;
        else if (state === 'gone' || state.status !== 'running') shells.set(item.id, state);
      }
      if (!unknown && shells.size === 0) shellsChecked.add(entry.id);
    }
    const since = endedSince.get(entry.id) ?? new Map<string, number>();
    endedSince.set(entry.id, since);
    const ended = on.filter((item) => !item.ended && (shells.has(item.id) || !isLive(item, work.items)));
    for (const id of since.keys()) if (!ended.some((item) => item.id === id)) since.delete(id);
    for (const item of ended) if (!since.has(item.id)) since.set(item.id, now());
    const due = ended.filter((item) => (since.get(item.id) ?? now()) + waitGraceMs <= now());
    if (due.length === 0) {
      const lefts = ended.map((item) => (since.get(item.id) ?? now()) + waitGraceMs - now());
      return lefts.length > 0 ? { hold: Math.min(waitCheckMs, ...lefts), newTurn: false } : null;
    }
    const inbox = await readInbox(entry.sessionId);
    if (inbox === null) return null;
    const cursor = child.records.findIndex((record) => recordIdSchema.safeParse(record).data?.id === entry.afterIdleId);
    const evidence = { notices: [...inboxNotices(inbox), ...historyNotices(cursor === -1 ? child.records : child.records.slice(0, cursor))], jobs: work.jobs, shells };
    for (const item of due) since.delete(item.id);
    const text = endedText(wait.waitingFor, due.map((item) => endedLine(item, evidence)), on.filter((item) => !item.ended && !due.includes(item)));
    entry.checkIn = { messageId: createMessageId(now()), reason: 'ended', text };
    entry.waiting = { ...wait, on: on.map((item) => (due.includes(item) ? { ...item, ended: true as const } : item)) };
    await persist([entry.id]);
    await sendCheckIn(entry);
    return { hold: waitCheckMs, newTurn: false };
  };

  const watchWait = async (entry: DispatchEntry, child: WatchedChild, current: Waiting, reportIsNew: boolean) => {
    if (reportIsNew) return { hold: settleRecheckMs, newTurn: false };
    const work = await readOwnWork(entry.sessionId, child.active);
    if (work?.waitsOnAnswer) {
      if (current.blocked) return { hold: waitCheckMs, newTurn: false };
      entry.waiting = { ...current, blocked: true };
      const body = [`Status: waiting\n${current.summary}\n${waitingLine(current)}`, ASKS_LINE].join('\n\n');
      return mintForParent(entry, child.title, entry.afterIdleId, { outcome: COMPLETED, body, status: 'waiting', wakesLead: true });
    }
    const wait = { ...current };
    if (wait.blocked && work) {
      delete wait.blocked;
      entry.waiting = wait;
      await persist([entry.id]);
    }
    if (wait.on && work) {
      const told = await tellEnded(entry, child, wait, work);
      if (told) return told;
    }
    const overdueAt = wait.at + overdueAfterMs(wait.minutes);
    let reason: 'overdue' | 'nothing-runs' | null = now() >= overdueAt ? 'overdue' : null;
    if (!reason) {
      if (wait.asked || wait.on || work === null || work.running.length > 0) {
        nothingRunsSince.delete(entry.id);
        return { hold: Math.min(waitCheckMs, overdueAt - now()), newTurn: false };
      }
      const since = nothingRunsSince.get(entry.id) ?? now();
      nothingRunsSince.set(entry.id, since);
      const left = since + waitGraceMs - now();
      if (left > 0) return { hold: left, newTurn: false };
      reason = 'nothing-runs';
    }
    nothingRunsSince.delete(entry.id);
    if (wait.checkIns >= CHECK_INS_BEFORE_PARENT) {
      entry.waiting = { ...wait, escalated: true };
      const body = [
        `Status: waiting\n${wait.summary}\n${waitingLine(wait)}`,
        `It has been waiting for ${minutesSince(wait.since, now())} minutes on: ${wait.waitingFor}. ${CHECK_INS_BEFORE_PARENT} check-ins with it did not end the wait${reason === 'nothing-runs' ? ', and nothing it started is running now' : ''}.`,
      ].join('\n\n');
      return mintForParent(entry, child.title, entry.afterIdleId, { outcome: COMPLETED, body, status: 'waiting', wakesLead: true });
    }
    entry.checkIn = { messageId: createMessageId(now()), reason, text: checkInText(reason, wait, now()), waitAt: wait.at };
    entry.waiting = { ...wait, at: now(), asked: true };
    await persist([entry.id]);
    await sendCheckIn(entry);
    return { hold: waitCheckMs, newTurn: false };
  };

  const decide = async (entry: DispatchEntry, child: WatchedChild, turns: FollowedTurn[]): Promise<'legacy' | 'minted' | { hold: number; newTurn: boolean }> => {
    const target = turns.at(-1);
    const report = unusedReport(entry, child.report);
    const placement = report ? placeReport(entry, report, turns, child.newestIdleId) : null;
    if (report && placement === 'passed' && entry.afterIdleId) {
      return deliverReported(entry, child, [], { idleId: entry.afterIdleId, outcome: COMPLETED }, report);
    }
    if (!target) {
      const wait = entry.waiting;
      return wait && !wait.escalated && !entry.held && entry.afterIdleId ? watchWait(entry, child, wait, report !== null) : 'legacy';
    }
    if (!turns.every(({ outcome }) => outcome.state === 'completed')) {
      if (report && placement !== 'pending') entry.reportAt = report.at;
      delete entry.waiting;
      delete entry.reminded;
      return 'legacy';
    }
    if (placement === 'pending') return { hold: settleRecheckMs, newTurn: false };
    if (report) {
      const reported = placement !== null && placement !== 'passed' && placement !== 'by-time' ? turns.slice(0, placement.turn + 1) : turns;
      return deliverReported(entry, child, reported, reported.at(-1) ?? target, report);
    }
    if (entry.unreported) return 'legacy';
    if (!entry.reminded) return remind(entry, turns, target);
    entry.unreported = true;
    delete entry.reminded;
    delete entry.waiting;
    return 'legacy';
  };

  return { decide, sendSavedCheckIn, upgradeChild, forgetShellChecks: () => shellsChecked.clear() };
};
