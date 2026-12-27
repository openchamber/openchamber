import { z } from 'zod';
import { REPORT_TOOL } from '../openchamber-control/actions.js';
import { OPERATOR_CHILD_NOTE_SOURCE, OPERATOR_CHILD_STATUS_NOTE } from '../openchamber-sessions/create-session.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { askedSchema, firstAnswer, owesAnswerNow, placeAsked, wantsAnswerNow } from './asked.js';
import { ARCHIVED_NOTICE, combinedOutcome, outcomeBody, UNENDED_WAIT_MS } from './result-text.js';
import { endedLine, endedText, historyNotices, inboxNotices, isLive, watchedItemSchema } from './bound-wait.js';
import type { ShellState } from './bound-wait.js';
import type { OwnWork } from './own-work.js';
import type { SessionReport, WaitNote } from './report.js';
import { ASKS_LINE, OVER_ESTIMATE_LINE, type ReportCause } from './message.js';
import type { DispatchEntry, DispatchOutcome, DispatchPermissionRule, DispatchResultMessage } from './runtime.js';
import { cutOffTurn, hasUnendedTurn, realIdleId, turnEndedBy, type FollowedTurn } from './turns.js';
import { ownerKeyOf } from './remote-owner.js';

export const CHECK_IN_SOURCE = 'openchamber-check-in';
const CHECK_INS_BEFORE_PARENT = 2;
const OVER_ESTIMATE_FACTOR = 2;
const HUNG_FACTOR = 4;
const HUNG_AFTER_MIN = 120;
const PASSED_KEPT = 3;
const MINUTE_MS = 60_000;

const time = z.number().finite().nonnegative();

const waitingSchema = z.object({
  since: time,
  at: time,
  minutes: z.number().finite().positive(),
  waitingFor: z.string(),
  summary: z.string(),
  checkIns: z.number().int().nonnegative(),
  first: z.number().finite().positive().optional(),
  reports: z.number().int().positive().optional(),
  overTold: z.literal(true).optional(),
  stopAsked: z.literal(true).optional(),
  asked: z.literal(true).optional(),
  escalated: z.literal(true).optional(),
  hungTold: z.literal(true).optional(),
  blocked: z.literal(true).optional(),
  on: z.array(watchedItemSchema).optional(),
});

export const statusEntryFields = {
  reportAt: time.optional(),
  silent: z.literal(true).optional(),
  reminded: z.literal(true).optional(),
  passed: z.array(z.string()).optional(),
  unreported: z.literal(true).optional(),
  waiting: waitingSchema.optional(),
  episode: waitingSchema.extend({ openTurn: time.optional() }).optional(),
  interim: z.literal(true).optional(),
  promptedAt: time.optional(),
  asked: askedSchema.optional().catch(undefined),
  quiet: z.array(z.string()).optional(),
  claimed: z.array(z.string()).optional(),
  statusNote: z.union([z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/), z.literal(true)]).optional(),
  checkIn: z.object({
    messageId: z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/),
    reason: z.enum(['overdue', 'nothing-runs', 'no-status', 'ended']),
    text: z.string(),
    waitAt: time.optional(),
    stop: z.literal(true).optional(),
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

type OpenChild = Pick<WatchedChild, 'title' | 'active' | 'report'>;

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
  buildMessage: (input: { sessionId: string; title: string; outcome: DispatchOutcome; body: string; status?: SessionReport['state']; wakesLead?: true; cause?: ReportCause }) => DispatchResultMessage;
  postToChild: (sessionId: string, message: ChildMessage) => Promise<void>;
  readChild: (sessionId: string) => Promise<ChildPermissions | null>;
  writePermissions: (sessionId: string, permissions: DispatchPermissionRule[]) => Promise<void>;
  isCurrent: (entry: DispatchEntry) => boolean;
}

const recordIdSchema = z.object({ id: z.string() });

const hasStatus = (value: unknown): value is { status: unknown } =>
  value !== null && (typeof value === 'object' || typeof value === 'function') && 'status' in value;

const COMPLETED: DispatchOutcome = { state: 'completed', text: '', errorMessage: '' };

const REPORT_RULE = { action: REPORT_TOOL, resource: '*', effect: 'allow' } as const;
const reportRuleSchema = z.object({ action: z.literal(REPORT_TOOL), effect: z.literal('allow') });
const isReportRule = (rule: DispatchPermissionRule) => reportRuleSchema.safeParse(rule).success;


const unusedReport = (entry: DispatchEntry, report: SessionReport | null) =>
  (report && report.at > Math.max(entry.reportAt ?? 0, entry.dispatchedAt) ? report : null);

const resolvedCursor = (entry: Pick<DispatchEntry, 'afterIdleId'>, records: unknown[]) =>
  (entry.afterIdleId ? realIdleId(records, entry.afterIdleId) : entry.afterIdleId);

const placeReport = (entry: DispatchEntry, report: SessionReport, turns: FollowedTurn[], newestIdleId: string | null, records: unknown[]): ReportPlacement => {
  if (report.afterIdleId === undefined) return 'by-time';
  const after = report.afterIdleId === null ? null : realIdleId(records, report.afterIdleId);
  const turn = turns.findIndex((_, index) => (index === 0 ? resolvedCursor(entry, records) : turns[index - 1]?.idleId) === after);
  if (turn !== -1) return { turn };
  if (after === newestIdleId) return 'pending';
  return (entry.afterIdleId ?? null) === null ? 'by-time' : 'passed';
};

const REMINDER = `You ended your turn without a status. Call ${REPORT_TOOL} with state done, waiting, needs-decision or failed, then end your turn. If you do not have that tool, end your turn again and your answer goes out as it is.`;

const minutesSince = (from: number, now: number) => Math.max(0, Math.round((now - from) / MINUTE_MS));

export const overdueAfterMs = (minutes: number) => Math.max(minutes * 1.5, minutes + 10) * MINUTE_MS;

export const firstEstimate = (wait: Pick<Waiting, 'first' | 'minutes'>) => wait.first ?? wait.minutes;

const overEstimateAt = (wait: Pick<Waiting, 'since' | 'first' | 'minutes'>) => wait.since + OVER_ESTIMATE_FACTOR * firstEstimate(wait) * MINUTE_MS;

const hungAfter = (wait: Pick<Waiting, 'since' | 'first' | 'minutes'>) => wait.since + Math.max(HUNG_AFTER_MIN, HUNG_FACTOR * firstEstimate(wait)) * MINUTE_MS;

export const isHung = (wait: Pick<Waiting, 'since' | 'first' | 'minutes'>, now: number) => now >= hungAfter(wait);

export const isOverEstimate = (wait: Pick<Waiting, 'since' | 'first' | 'minutes'>, now: number) => now >= overEstimateAt(wait);

const toldAll = (wait: Waiting) => Boolean(wait.escalated || (wait.overTold && wait.stopAsked));

export const currentWait = ({ episode, waiting }: DispatchEntry): Waiting | undefined => (episode?.openTurn === undefined ? waiting : episode);

export const openTurnDeadline = (entry: DispatchEntry) => {
  const wait = currentWait(entry);
  return wait && !toldAll(wait) ? [overEstimateAt(wait)] : [];
};

const waitFrom = (entry: DispatchEntry, report: SessionReport): Waiting => {
  if (entry.episode?.openTurn === report.at) {
    const { openTurn: _reported, ...wait } = entry.episode;
    return wait;
  }
  const before = entry.episode ?? entry.waiting;
  const minutes = report.minutes ?? 30;
  const episode = report.episode ?? {
    since: before?.since ?? report.at,
    first: before ? firstEstimate(before) : minutes,
    reports: before ? (before.reports ?? 1) + 1 : 1,
  };
  const same = before?.since === episode.since ? before : undefined;
  const wait: Waiting = {
    ...episode,
    at: report.at,
    minutes,
    waitingFor: report.waitingFor ?? 'its own work',
    summary: report.summary,
    checkIns: same?.escalated ? 0 : same?.checkIns ?? 0,
  };
  if (same?.overTold) wait.overTold = true;
  if (same?.stopAsked) wait.stopAsked = true;
  if (same?.hungTold) wait.hungTold = true;
  if (report.waitingOn) wait.on = report.waitingOn;
  return wait;
};

const setWaitAside = (entry: DispatchEntry) => {
  const before = entry.episode ?? entry.waiting;
  delete entry.waiting;
  if (!before) return;
  entry.episode = { ...before, openTurn: undefined };
  delete entry.episode.openTurn;
};

const waitNote = (wait: Waiting): WaitNote => {
  const note: WaitNote = { since: wait.since, at: wait.at, minutes: wait.minutes, first: firstEstimate(wait), reports: wait.reports ?? 1, waitingFor: wait.waitingFor };
  if (wait.escalated) note.escalated = true;
  return note;
};

const reportCount = ({ reports = 1 }: Waiting) => `${reports} waiting report${reports === 1 ? '' : 's'}`;

const episodeLine = (wait: Waiting, now: number) =>
  `Waiting ${minutesSince(wait.since, now)} min so far over ${reportCount(wait)}; its first estimate was ${firstEstimate(wait)} min.`;

const stopText = (wait: Waiting, now: number) =>
  `You first estimated ${firstEstimate(wait)} minutes for this wait (${wait.waitingFor}); ${minutesSince(wait.since, now)} minutes have passed over ${reportCount(wait)}. Stop polling. Find out why it takes this long, then report needs-decision or failed with the cause and what you need. Report waiting again only when you found the cause and know when it ends; put both in the summary.`;

const waitingLine = ({ waitingFor, minutes }: Pick<Waiting, 'waitingFor' | 'minutes'>) => `Waiting for: ${waitingFor} (about ${minutes} min)`;

const statusHeader = (report: SessionReport) => [
  `Status: ${report.state}`,
  report.summary,
  ...(report.state === 'needs-decision' && report.question ? [`Question: ${report.question}`] : []),
].join('\n');

const checkInText = (reason: 'overdue' | 'nothing-runs', wait: Waiting, now: number) => (reason === 'overdue'
  ? `You reported waiting for: ${wait.waitingFor}, expected about ${wait.minutes} minutes; ${minutesSince(wait.at, now)} minutes have passed. If that is still how it should be, report waiting again with a new estimate and nothing changes. If the work finished or is no longer needed, stop what you no longer need and report the result.`
  : `You reported waiting for: ${wait.waitingFor}, but nothing you started is running now that would wake you. Check what happened to it and report where things stand.`);

export const createStatusDelivery = ({ now, waitCheckMs, waitGraceMs, settleRecheckMs, nothingRunsSince, readInbox, readShell, persist, readOwnWork, createMessageId, buildMessage, postToChild, readChild, writePermissions, isCurrent }: StatusDeliveryOptions) => {
  const endedSince = new Map<string, Map<string, number>>();
  const shellsChecked = new Set<string>();
  const rotatedCheckIns = new WeakSet<CheckIn>();
  const rotatedStatusNotes = new Set<string>();

  const sendCheckIn = async (entry: DispatchEntry) => {
    const checkIn = entry.checkIn;
    if (!checkIn || !isCurrent(entry)) return;
    let admitted: boolean;
    try {
      const outcome = await sendSyntheticWithConflictRecovery(checkIn.messageId, {
        now,
        isCurrent: () => isCurrent(entry) && entry.checkIn === checkIn,
        send: (id) => postToChild(entry.sessionId, {
          id,
          text: checkIn.text,
          description: 'Status check',
          metadata: { source: CHECK_IN_SOURCE, reason: checkIn.reason, parentSessionID: entry.parentSessionId },
          delivery: 'steer',
          resume: true,
        }),
        rotateId: rotatedCheckIns.has(checkIn)
          ? undefined
          : async (conflictingId) => {
            if (!isCurrent(entry) || entry.checkIn !== checkIn || checkIn.messageId !== conflictingId) return null;
            const next = createMessageId(now());
            checkIn.messageId = next;
            try { await persist([entry.id]); } catch (error) { checkIn.messageId = conflictingId; throw error; }
            if (!isCurrent(entry) || entry.checkIn !== checkIn) return null;
            rotatedCheckIns.add(checkIn);
            return next;
          },
        onConflict: (event) => console.warn(formatSyntheticConflictWarning('dispatch-results', { sessionID: entry.sessionId, entityId: entry.id }, event)),
      });
      if (outcome === 'aborted' || !isCurrent(entry)) return;
      admitted = true;
    } catch (error) {
      if (!hasStatus(error) || error.status !== 404) throw error;
      if (!isCurrent(entry)) return;
      admitted = false;
    }
    delete entry.checkIn;
    if (admitted && checkIn.waitAt !== undefined && entry.waiting) entry.waiting = { ...entry.waiting, checkIns: entry.waiting.checkIns + 1 };
    await persist([entry.id]);
    console.log(`[dispatch-results] checked in with ${entry.sessionId} (${checkIn.reason})`);
  };

  const sendSavedCheckIn = async (entry: DispatchEntry, child: Pick<WatchedChild, 'report' | 'newestIdleId' | 'records'>) => {
    const { checkIn } = entry;
    if (!checkIn) return;
    const report = unusedReport(entry, child.report);
    if (checkIn.stop ? !report || report.state === 'waiting' : !report && child.newestIdleId === resolvedCursor(entry, child.records)) return sendCheckIn(entry);
    if (checkIn.waitAt !== undefined && entry.waiting) entry.waiting = { ...entry.waiting, at: checkIn.waitAt };
    delete entry.checkIn;
    await persist([entry.id]);
    console.log(`[dispatch-results] dropped a check-in with ${entry.sessionId}: it went on since`);
  };

  const upgradeChild = async (entry: DispatchEntry) => {
    if (entry.statusNote === true || !isCurrent(entry)) return;
    const current = await readChild(entry.sessionId);
    if (!isCurrent(entry) || !current || current.ownerId !== ownerKeyOf(entry)) return;
    if (current.permissions.some(isReportRule) && entry.statusNote === undefined) {
      entry.statusNote = true;
      return persist([entry.id]);
    }
    if (entry.statusNote === undefined) {
      entry.statusNote = createMessageId(now());
      await persist([entry.id]);
      if (!isCurrent(entry)) return;
    }
    let currentNoteId = entry.statusNote;
    const outcome = await sendSyntheticWithConflictRecovery(currentNoteId, {
      now,
      isCurrent: () => isCurrent(entry) && entry.statusNote === currentNoteId,
      send: (id) => postToChild(entry.sessionId, {
        id, text: OPERATOR_CHILD_STATUS_NOTE, description: "Part of another session's work",
        metadata: { source: OPERATOR_CHILD_NOTE_SOURCE, parentSessionID: entry.parentSessionId }, resume: false,
      }),
      rotateId: rotatedStatusNotes.has(entry.id)
        ? undefined
        : async (conflictingId) => {
          if (!isCurrent(entry) || entry.statusNote !== conflictingId) return null;
          const next = createMessageId(now());
          entry.statusNote = next;
          try { await persist([entry.id]); } catch (error) { entry.statusNote = conflictingId; throw error; }
          if (!isCurrent(entry) || entry.statusNote !== next) return null;
          currentNoteId = next;
          rotatedStatusNotes.add(entry.id);
          return next;
        },
      onConflict: (event) => console.warn(formatSyntheticConflictWarning('dispatch-results', { sessionID: entry.sessionId, entityId: entry.id }, event)),
    });
    if (outcome === 'aborted' || !isCurrent(entry)) return;
    rotatedStatusNotes.delete(entry.id);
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

  const mintForParent = (entry: DispatchEntry, title: string, target: string | null | undefined, message: { outcome: DispatchOutcome; body: string; status?: SessionReport['state']; wakesLead?: true; cause?: ReportCause; lands?: true | undefined }, wait = entry.waiting) => {
    entry.messageId = createMessageId(now());
    if (target) entry.targetIdleId = target;
    const outgoing = buildMessage({ sessionId: entry.sessionId, title, ...message });
    if (message.lands) outgoing.metadata.lands = true;
    if (message.status === 'waiting' && wait) outgoing.metadata.wait = waitNote(wait);
    entry.outgoing = outgoing;
    return 'minted' as const;
  };

  const rememberQuiet = (entry: DispatchEntry, turns: FollowedTurn[]) => {
    entry.quiet = [...(entry.quiet ?? []), ...turns.map(({ idleId }) => idleId)].slice(-PASSED_KEPT);
  };

  const keepForLater = (entry: DispatchEntry, turns: FollowedTurn[]) => {
    if (turns.length === 0) return;
    rememberQuiet(entry, turns);
    entry.passed = [...(entry.passed ?? []), ...turns.map((turn) => outcomeBody(turn.outcome, entry.sessionId))].slice(-PASSED_KEPT);
  };

  const deliverReported = async (entry: DispatchEntry, child: WatchedChild, turns: FollowedTurn[], target: FollowedTurn, report: SessionReport, notice = '') => {
    const answersParent = owesAnswerNow(entry, turns);
    const answerNow = wantsAnswerNow(entry, turns);
    if (report.state === 'waiting' && (entry.held || (turns.length > 1 && !entry.waiting))) {
      const earlier = turns.slice(0, -1);
      const message: Parameters<typeof mintForParent>[3] = { ...combinedOutcome(earlier, entry, ''), cause: 'works' };
      if (owesAnswerNow(entry, earlier)) {
        message.wakesLead = true;
        message.cause = wantsAnswerNow(entry, earlier) ? 'answer' : 'reply';
      }
      return mintForParent(entry, child.title, earlier.at(-1)?.idleId ?? entry.afterIdleId, message);
    }
    entry.reportAt = report.at;
    delete entry.reminded;
    delete entry.unreported;
    delete entry.watching;
    if (report.state !== 'waiting') {
      const passed = entry.passed ?? [];
      delete entry.passed;
      delete entry.quiet;
      if (report.state === 'needs-decision') setWaitAside(entry);
      else {
        delete entry.waiting;
        delete entry.episode;
      }
      const { outcome, body } = turns.length > 0 || entry.held ? combinedOutcome(turns, entry, notice) : { outcome: COMPLETED, body: '' };
      const message: Parameters<typeof mintForParent>[3] = { outcome, body: [statusHeader(report), ...passed, body].filter(Boolean).join('\n\n'), status: report.state, lands: report.lands };
      if (answersParent) message.wakesLead = true;
      if (answerNow) message.cause = 'answer';
      return mintForParent(entry, child.title, target.idleId, message);
    }
    const wait = waitFrom(entry, report);
    delete entry.episode;
    keepForLater(entry, turns.slice(0, -1));
    endedSince.delete(entry.id);
    const asks = (await readOwnWork(entry.sessionId, child.active))?.waitsOnAnswer === true;
    entry.waiting = asks ? { ...wait, blocked: true } : wait;
    const wakes = asks || answersParent;
    if (!wakes) {
      entry.silent = true;
      rememberQuiet(entry, turns.slice(-1));
    }
    const body = [
      `${statusHeader(report)}\n${waitingLine(wait)}`,
      ...((wait.reports ?? 1) > 1 ? [episodeLine(wait, now())] : []),
      ...(asks ? [ASKS_LINE] : []),
      answersParent ? outcomeBody(target.outcome, entry.sessionId) : `Its full answer is left out; read it with session.messages for ${entry.sessionId}.`,
    ].join('\n\n');
    const note: Parameters<typeof mintForParent>[3] = { outcome: target.outcome, body, status: 'waiting' };
    if (wakes) note.wakesLead = true;
    if (asks) note.cause = 'asks';
    else if (answersParent) note.cause = answerNow ? 'answer' : 'reply';
    return mintForParent(entry, child.title, target.idleId, note);
  };

  const mintFinalStatus = async (entry: DispatchEntry, child: WatchedChild, turns: FollowedTurn[], notice: string) => {
    const report = unusedReport(entry, child.report);
    const target = turns.at(-1);
    if (!target || !report || report.state === 'waiting' || !turns.every(({ outcome }) => outcome.state === 'completed')) return false;
    const placement = placeReport(entry, report, turns, child.newestIdleId, child.records);
    if (placement === 'pending' || placement === 'passed' || (placement !== 'by-time' && placement.turn !== turns.length - 1)) return false;
    await deliverReported(entry, child, turns, target, report, notice);
    return true;
  };

  const deliverAnswer = async (entry: DispatchEntry, title: string, turns: FollowedTurn[], target: FollowedTurn, wait: Waiting) => {
    keepForLater(entry, turns.slice(0, -1));
    delete entry.reminded;
    const body = `${outcomeBody(target.outcome, entry.sessionId)}\n\nIt gave no new status and goes on waiting for: ${wait.waitingFor}.`;
    const message: Parameters<typeof mintForParent>[3] = { outcome: target.outcome, body, status: 'waiting', wakesLead: true, cause: wantsAnswerNow(entry, turns) ? 'answer' : 'reply' };
    return mintForParent(entry, title, target.idleId, message);
  };

  const deliverMissed = async (entry: DispatchEntry, child: WatchedChild, missed: string[], missedNow: boolean) => {
    const turns = missed.flatMap((idleId) => turnEndedBy(child.records, idleId));
    const sent = new Set(turns.map(({ outcome }) => outcomeBody(outcome, entry.sessionId)));
    entry.quiet = entry.quiet?.filter((idleId) => !missed.includes(idleId));
    entry.passed = entry.passed?.filter((body) => !sent.has(body));
    const message: Parameters<typeof mintForParent>[3] = { ...combinedOutcome(turns, entry, ''), wakesLead: true, cause: missedNow ? 'answer' : 'reply' };
    if (entry.waiting) message.status = 'waiting';
    return mintForParent(entry, child.title, entry.afterIdleId, message);
  };

  const remind = async (entry: DispatchEntry, turns: FollowedTurn[], target: FollowedTurn) => {
    const asked = owesAnswerNow(entry, turns);
    entry.held = {
      since: entry.held?.since ?? now(),
      bodies: [...(entry.held?.bodies ?? []), ...turns.map((turn) => outcomeBody(turn.outcome, entry.sessionId))],
    };
    if (asked) entry.held.asked = true;
    if (wantsAnswerNow(entry, turns)) entry.held.askedNow = true;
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

  const waitStillRuns = async (wait: Waiting, sessionId: string, active: ReadonlySet<string>) => {
    const work = await readOwnWork(sessionId, active);
    if (!work) return false;
    return wait.on ? wait.on.some((item) => !item.ended && isLive(item, work.items)) : work.running.length > 0;
  };

  const overNote = (wait: Waiting): Parameters<typeof mintForParent>[3] => ({
    outcome: COMPLETED,
    body: [`Status: waiting\n${wait.summary}\n${waitingLine(wait)}`, `${episodeLine(wait, now())} ${OVER_ESTIMATE_LINE}`].join('\n\n'),
    status: 'waiting',
    wakesLead: true,
  });

  const stopCheckIn = (wait: Waiting): CheckIn => ({ messageId: createMessageId(now()), reason: 'overdue', text: stopText(wait, now()), stop: true });

  const noteOpenTurn = async (entry: DispatchEntry, report: SessionReport) => {
    if (report.state === 'waiting') {
      if (entry.episode?.openTurn === report.at) return;
      entry.episode = { ...waitFrom(entry, report), openTurn: report.at };
    } else if (entry.episode?.openTurn === undefined) return;
    else if (report.state === 'needs-decision') delete entry.episode.openTurn;
    else delete entry.episode;
    await persist([entry.id]);
  };

  const watchOpenTurn = async (entry: DispatchEntry, child: OpenChild, send: () => Promise<'sent' | 'aborted' | { hold: number }>): Promise<number | undefined> => {
    const report = unusedReport(entry, child.report);
    if (report) await noteOpenTurn(entry, report);
    const saysWaiting = !report || report.state === 'waiting';
    if (entry.checkIn?.stop) {
      if (saysWaiting) await sendCheckIn(entry);
      else {
        delete entry.checkIn;
        await persist([entry.id]);
      }
    }
    const wait = currentWait(entry);
    if (!saysWaiting || !wait || toldAll(wait) || entry.messageId) return undefined;
    const left = overEstimateAt(wait) - now();
    if (left > 0) return Math.min(left, waitCheckMs);
    if (!report && !await waitStillRuns(wait, entry.sessionId, child.active)) return waitCheckMs;
    const change = (next: Partial<Waiting>) => {
      if (entry.episode?.openTurn !== undefined) entry.episode = { ...entry.episode, ...next };
      else entry.waiting = { ...wait, ...next };
    };
    if (!wait.overTold) {
      change({ overTold: true });
      entry.interim = true;
      mintForParent(entry, child.title, null, overNote(wait), wait);
      await persist([entry.id]);
      if (await send() === 'aborted') return undefined;
    }
    entry.checkIn = stopCheckIn(wait);
    change({ overTold: true, at: now(), asked: true, stopAsked: true });
    await persist([entry.id]);
    await sendCheckIn(entry);
    return undefined;
  };

  const watchWait = async (entry: DispatchEntry, child: WatchedChild, current: Waiting, reportIsNew: boolean) => {
    if (reportIsNew) return { hold: settleRecheckMs, newTurn: false };
    const work = await readOwnWork(entry.sessionId, child.active);
    if (work?.waitsOnAnswer) {
      if (current.blocked) return { hold: waitCheckMs, newTurn: false };
      entry.waiting = { ...current, blocked: true };
      const body = [`Status: waiting\n${current.summary}\n${waitingLine(current)}`, ASKS_LINE].join('\n\n');
      return mintForParent(entry, child.title, entry.afterIdleId, { outcome: COMPLETED, body, status: 'waiting', wakesLead: true, cause: 'asks' });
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
    if (isOverEstimate(wait, now())) {
      if (!wait.overTold) {
        entry.waiting = { ...wait, overTold: true };
        return mintForParent(entry, child.title, entry.afterIdleId, overNote(wait));
      }
      if (!wait.stopAsked) {
        entry.checkIn = stopCheckIn(wait);
        entry.waiting = { ...wait, at: now(), asked: true, stopAsked: true };
        await persist([entry.id]);
        await sendCheckIn(entry);
        return { hold: waitCheckMs, newTurn: false };
      }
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
    const runs = work === null || work.running.length > 0;
    if (wait.checkIns >= CHECK_INS_BEFORE_PARENT && runs && (wait.hungTold || !isHung(wait, now()))) {
      nothingRunsSince.delete(entry.id);
      return { hold: waitCheckMs, newTurn: false };
    }
    nothingRunsSince.delete(entry.id);
    if (wait.checkIns >= CHECK_INS_BEFORE_PARENT) {
      entry.waiting = { ...wait, ...(runs ? { hungTold: true } : { escalated: true }) };
      const body = [
        `Status: waiting\n${wait.summary}\n${waitingLine(wait)}`,
        `It has been waiting for ${minutesSince(wait.since, now())} minutes on: ${wait.waitingFor}. ${CHECK_INS_BEFORE_PARENT} check-ins with it did not end the wait, ${runs ? 'and what it started may still be running' : 'and nothing it started is running now'}.`,
      ].join('\n\n');
      return mintForParent(entry, child.title, entry.afterIdleId, { outcome: COMPLETED, body, status: 'waiting', wakesLead: true, cause: runs ? 'hung' : 'stopped' });
    }
    entry.checkIn = { messageId: createMessageId(now()), reason, text: checkInText(reason, wait, now()), waitAt: wait.at };
    entry.waiting = { ...wait, at: now(), asked: true };
    await persist([entry.id]);
    await sendCheckIn(entry);
    return { hold: waitCheckMs, newTurn: false };
  };

  const keepPassed = (entry: DispatchEntry) => {
    if (entry.passed?.length) entry.held = { ...entry.held, since: entry.held?.since ?? now(), bodies: [...entry.passed, ...(entry.held?.bodies ?? [])] };
    delete entry.passed;
    delete entry.quiet;
  };

  const closeTurns = (entry: DispatchEntry, records: unknown[], turns: FollowedTurn[]) => {
    if (!hasUnendedTurn(records)) return turns;
    const since = nothingRunsSince.get(entry.id) ?? now();
    nothingRunsSince.set(entry.id, since);
    const left = since + UNENDED_WAIT_MS - now();
    if (left > 0) return { hold: left, newTurn: false };
    entry.lastMessage = true;
    return [...turns, ...cutOffTurn(records, turns.at(-1)?.idleId ?? entry.afterIdleId ?? '')];
  };

  const keepMissed = (entry: DispatchEntry, records: unknown[], missed: string[]) => {
    const bodies = missed.flatMap((idleId) => turnEndedBy(records, idleId)).map(({ outcome }) => outcomeBody(outcome, entry.sessionId));
    entry.passed = [...(entry.passed ?? []), ...bodies.filter((body) => !entry.passed?.includes(body))];
    keepPassed(entry);
    if (missed.length > 0 && entry.held) entry.held.asked = true;
  };

  const mintArchived = async (entry: DispatchEntry, child: WatchedChild, ended: FollowedTurn[]) => {
    const turns = closeTurns(entry, child.records, ended);
    if (!Array.isArray(turns)) return turns;
    const { missed } = await placeAsked(entry, { records: child.records, turns: ended, readInbox: () => readInbox(entry.sessionId) });
    keepMissed(entry, child.records, missed);
    delete entry.checkIn;
    if (turns.length === 0 && !entry.held && !entry.waiting) {
      console.log(`[dispatch-results] ${entry.sessionId} no longer reports to ${entry.parentSessionId}`);
      return 'nothing-owed';
    }
    if (await mintFinalStatus(entry, child, turns, ARCHIVED_NOTICE)) return 'minted';
    const notice = entry.waiting ? `It was waiting for: ${entry.waiting.waitingFor}.\n${ARCHIVED_NOTICE}` : ARCHIVED_NOTICE;
    delete entry.waiting;
    delete entry.watching;
    return mintForParent(entry, child.title, turns.at(-1)?.idleId ?? entry.afterIdleId, { ...combinedOutcome(turns, entry, notice), wakesLead: true });
  };

  const decide = async (entry: DispatchEntry, child: WatchedChild, turns: FollowedTurn[]): Promise<'legacy' | 'minted' | { hold: number; newTurn: boolean }> => {
    const target = turns.at(-1);
    const { forgotten, missed, missedNow } = await placeAsked(entry, { records: child.records, turns, readInbox: () => readInbox(entry.sessionId) });
    if (missed.length > 0) return deliverMissed(entry, child, missed, missedNow);
    if (forgotten) await persist([entry.id]);
    const report = unusedReport(entry, child.report);
    const placement = report ? placeReport(entry, report, turns, child.newestIdleId, child.records) : null;
    if (report && placement === 'passed' && entry.afterIdleId) {
      return deliverReported(entry, child, [], { idleId: entry.afterIdleId, outcome: COMPLETED }, report);
    }
    if (!target) {
      const wait = entry.waiting;
      return wait && !wait.escalated && !entry.held && entry.afterIdleId ? watchWait(entry, child, wait, report !== null) : 'legacy';
    }
    if (!turns.every(({ outcome }) => outcome.state === 'completed')) {
      if (report && placement !== 'pending') entry.reportAt = report.at;
      keepPassed(entry);
      setWaitAside(entry);
      delete entry.reminded;
      return 'legacy';
    }
    if (placement === 'pending') return { hold: settleRecheckMs, newTurn: false };
    const answer = firstAnswer(entry, turns);
    const answered = turns[answer];
    const wait = entry.held ? undefined : entry.waiting;
    if (report) {
      const reported = placement !== null && placement !== 'passed' && placement !== 'by-time' ? turns.slice(0, placement.turn + 1) : turns;
      if (wait && answered && report.state === 'waiting' && answer < reported.length - 1) return deliverAnswer(entry, child.title, turns.slice(0, answer + 1), answered, wait);
      return deliverReported(entry, child, reported, reported.at(-1) ?? target, report);
    }
    if (wait && answered) return deliverAnswer(entry, child.title, turns.slice(0, answer + 1), answered, wait);
    if (entry.unreported) return 'legacy';
    if (entry.waiting && !entry.waiting.escalated && !entry.held && await waitStillRuns(entry.waiting, entry.sessionId, child.active)) {
      keepForLater(entry, turns);
      entry.afterIdleId = target.idleId;
      await persist([entry.id]);
      return { hold: settleRecheckMs, newTurn: false };
    }
    if (!entry.reminded) return remind(entry, turns, target);
    entry.unreported = true;
    keepPassed(entry);
    delete entry.reminded;
    setWaitAside(entry);
    return 'legacy';
  };

  return { decide, mintArchived, watchOpenTurn, sendSavedCheckIn, upgradeChild, forgetShellChecks: () => shellsChecked.clear() };
};
