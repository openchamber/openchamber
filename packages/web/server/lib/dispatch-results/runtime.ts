import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { createHubSubscription } from '../event-stream/hub-subscription.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { createDispatchResultStore } from './store.js';
import { createTeamStanding, type LeadReportSources } from './team-standing.js';
import { combinedOutcome, DELETED_OUTCOME, joinBodies, NOTHING_LEFT_NOTICE, NEXT_TURN_NOTICE, outcomeBody, stillRunningNotice, WAIT_LIMIT_MS } from './result-text.js';
import { createOwnWork, type OwnWorkSources } from './own-work.js';
import { createBoundWaitReads } from './bound-wait-reads.js';
import { archivedEventSchema, deletedEventSchema, dispatchEventSchema, statusEventSchema } from './events.js';
import { REPORT_STATES, sessionReportMetadataSchema, waitNoteSchema, type SessionReport } from './report.js';
import { assignmentSchema, idleRecordSchema, measureAssignment } from './assignment.js';
import { createTickTimers } from './tick-timers.js';
import { createStatusDelivery, openTurnDeadline, statusEntryFields } from './status-delivery.js';
import { buildDispatchResultMessage, createMessageId, DISPATCH_RESULT_SOURCE, type DispatchOutcome, type DispatchResultMessage } from './message.js';
import { createTakeoverReporter, ownerKeyOf, ownerKeyOfSession, remoteEntryOwnerSchema, takeoverMessage, writeToOutbox, type DispatchOutbox, type RemoteEntryOwner } from './remote-owner.js';

export { buildDispatchResultMessage, createMessageId, escapeAttribute, type DispatchOutcome, type DispatchResultMessage } from './message.js';
import { BUSY_PARENT_RECHECK_MS, createBusyParentGate } from './busy-parent.js';

const FILE_NAME = 'dispatch-results.json';
const FILE_VERSION = 1;
const MAX_ENTRIES = 200;
const QUIET_MS = 500;
const SETTLE_RECHECK_MS = 2_000;
const SETTLE_RECHECKS = 3;
const RETRY_BASE_DELAY_MS = 2_000;
const RETRY_MAX_DELAY_MS = 60_000;
const FETCH_TIMEOUT_MS = 15_000;
const MESSAGE_PAGE_LIMIT = 50;
const MAX_FOLLOWED_DELIVERIES = 5;

const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/);
const messageIdSchema = z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/);
const timeSchema = z.number().finite().nonnegative();

const afterIdleSchema = z.string().min(1).nullable();

const entrySchema = z.object({
  id: z.string().min(1),
  parentSessionId: sessionIdSchema,
  sessionId: sessionIdSchema,
  dispatchedAt: timeSchema,
  afterIdleId: afterIdleSchema.optional(),
  messageId: messageIdSchema.optional(),
  follow: z.literal(true).optional(),
  awaitingTurn: z.literal(true).optional(),
  targetIdleId: z.string().min(1).optional(),
  held: z.object({ since: timeSchema, bodies: z.array(z.string()).min(1) }).optional(),
  watching: z.literal(true).optional(),
  remoteOwner: remoteEntryOwnerSchema.optional(),
  closing: z.literal(true).optional(),
  chosenByAuto: z.literal(true).optional(),
  outgoing: z.object({
    text: z.string(),
    description: z.string(),
    metadata: z.object({ source: z.literal(DISPATCH_RESULT_SOURCE), sessionID: z.string(), assignment: assignmentSchema.optional(), state: z.enum(['completed', 'error', 'cancelled']), status: z.enum(REPORT_STATES).optional(), title: z.string().optional(), wakesLead: z.literal(true).optional(), wait: waitNoteSchema.optional() }),
  }).optional(),
  ...statusEntryFields,
});

const storedFileSchema = z.object({ entries: z.array(z.unknown()) });

const assistantRecordSchema = z.object({
  type: z.literal('assistant'),
  content: z.array(z.unknown()).default([]),
  error: z.object({ message: z.string().optional() }).nullish(),
  time: z.object({ created: timeSchema }),
});

const textContentSchema = z.object({ type: z.literal('text'), text: z.string() });

const recordTypeSchema = z.object({ type: z.string() });
const recordIdSchema = z.object({ id: z.string() });
const sessionRecordSchema = z.object({
  title: z.string().optional(),
  time: z.object({ archived: z.number().nullish() }).optional(),
  metadata: z.unknown().optional(),
  permissions: z.array(z.json()).optional(),
});
export type DispatchPermissionRule = NonNullable<z.output<typeof sessionRecordSchema>['permissions']>[number];

const messagePageSchema = z.object({ data: z.array(z.unknown()) });

const errorCodeSchema = z.object({ code: z.string() });

export type DispatchEntry = z.infer<typeof entrySchema>;

export interface DispatchRegistration {
  parentSessionId: string;
  sessionId: string;
  dispatchedAt: number;
  afterIdleId?: string | null;
  remoteOwner?: RemoteEntryOwner;
  follow?: boolean;
  chosenByAuto?: true;
}

export interface DispatchResultsOptions extends LeadReportSources {
  globalEventHub: {
    subscribeEvent: (listener: (event: DispatchEventSource) => void) => () => void;
    subscribeStatus: (listener: (status: { type: string }) => void) => () => void;
    isConnected?: () => boolean;
  };
  buildOpenCodeUrl: (fetchPath: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  dataDir: string;
  isSessionArchived?: (sessionId: string) => boolean | Promise<boolean>;
  fetchImpl?: typeof fetch;
  now?: () => number;
  quietMs?: number;
  retryDelayMs?: (failures: number) => number;
  settleRecheckMs?: number;
  waitCheckMs?: number;
  waitGraceMs?: number;
  ownWorkSources?: () => OwnWorkSources;
  outbox?: () => DispatchOutbox | null;
  machineLabel?: () => string;
}

type WatchedSession =
  | { kind: 'running'; title: string; ownerId: string | null; archived: boolean; active: ReadonlySet<string>; report: SessionReport | null }
  | { kind: 'deleted' }
  | { kind: 'ended'; title: string; records: unknown[]; ownerId: string | null; archived: boolean; active: ReadonlySet<string>; report: SessionReport | null; newestIdleId: string | null };

interface ReadyResult {
  entry: DispatchEntry;
  outcome: DispatchOutcome;
}

interface DispatchEventSource {
  translated?: () => unknown[];
}

const hasMessage = (value: unknown): value is { message: unknown } =>
  value !== null && (typeof value === 'object' || typeof value === 'function') && 'message' in value;

const hasStatus = (value: unknown): value is { status: unknown } =>
  value !== null && (typeof value === 'object' || typeof value === 'function') && 'status' in value;

const parsedData = <Data>(parsed: z.ZodSafeParseResult<Data>) => parsed.success ? parsed.data : null;

const isDispatchEvent = (value: unknown): value is z.infer<typeof dispatchEventSchema> =>
  dispatchEventSchema.safeParse(value).success;

const retryDelay = (failures: number) => Math.min(RETRY_BASE_DELAY_MS * 2 ** Math.max(failures - 1, 0), RETRY_MAX_DELAY_MS);

const httpError = (message: string, status: number) => Object.assign(new Error(message), { status });

const assistantText = (assistant: z.infer<typeof assistantRecordSchema>) => assistant.content
  .map((item) => parsedData(textContentSchema.safeParse(item))?.text ?? '')
  .join('')
  .trim();

const OUTCOME_STATES = {
  succeeded: 'completed', failed: 'error', interrupted: 'cancelled',
} satisfies Record<z.infer<typeof idleRecordSchema>['outcome'], DispatchOutcome['state']>;

export const readDispatchOutcome = (records: unknown[], dispatchedAt: number, afterIdleId?: string | null, { withText = false }: { withText?: boolean } = {}): DispatchOutcome | null => {
  const idleIndex = records.findIndex((record) => parsedData(recordTypeSchema.safeParse(record))?.type === 'idle');
  if (idleIndex === -1) return null;
  const idle = parsedData(idleRecordSchema.safeParse(records[idleIndex]));
  if (!idle) return null;
  const byOrder = afterIdleId !== undefined;
  if (byOrder ? idle.id === afterIdleId : idle.time.created < dispatchedAt) return null;
  const baselineIndex = byOrder && afterIdleId !== null
    ? records.findIndex((record) => parsedData(recordIdSchema.safeParse(record))?.id === afterIdleId)
    : -1;
  const turnRecords = records.slice(idleIndex + 1, baselineIndex === -1 ? undefined : baselineIndex);
  const replies = turnRecords
    .map((record) => parsedData(assistantRecordSchema.safeParse(record)))
    .filter((assistant): assistant is z.infer<typeof assistantRecordSchema> => assistant !== null && (byOrder || assistant.time.created >= dispatchedAt));
  const reply = replies[0];
  const textReply = withText ? replies.find((assistant) => assistantText(assistant)) : reply;
  return {
    state: OUTCOME_STATES[idle.outcome],
    text: textReply ? assistantText(textReply) : '',
    errorMessage: reply?.error?.message?.trim() ?? '',
  };
};

export interface FollowedTurn {
  idleId: string;
  outcome: DispatchOutcome;
}

const turnsAfter = (records: unknown[], entry: Pick<DispatchEntry, 'afterIdleId' | 'dispatchedAt'>, upTo?: string): FollowedTurn[] => {
  const idles = records.flatMap((record, index) => {
    const idle = parsedData(idleRecordSchema.safeParse(record));
    return idle ? [{ index, id: idle.id }] : [];
  });
  if (entry.afterIdleId === undefined) {
    const outcome = readDispatchOutcome(records, entry.dispatchedAt);
    const newest = idles[0];
    return outcome && newest ? [{ idleId: newest.id, outcome }] : [];
  }
  const baseline = entry.afterIdleId === null ? -1 : idles.findIndex((idle) => idle.id === entry.afterIdleId);
  let newer = (baseline === -1 ? idles : idles.slice(0, baseline)).reverse();
  if (upTo) {
    const last = newer.findIndex((idle) => idle.id === upTo);
    if (last !== -1) newer = newer.slice(0, last + 1);
  }
  return newer.flatMap((idle, position) => {
    const before = position === 0 ? entry.afterIdleId ?? null : newer[position - 1]?.id ?? null;
    const outcome = readDispatchOutcome(records.slice(idle.index), entry.dispatchedAt, before);
    return outcome ? [{ idleId: idle.id, outcome }] : [];
  });
};

export function createDispatchResultsRuntime({
  watchReports,
  readRemoteTeam = async () => [],
  globalEventHub,
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  dataDir,
  isSessionArchived = async () => false,
  fetchImpl = fetch,
  now = Date.now,
  quietMs = QUIET_MS,
  retryDelayMs = retryDelay,
  settleRecheckMs = SETTLE_RECHECK_MS,
  waitCheckMs = 60_000,
  waitGraceMs = 30_000,
  ownWorkSources,
  outbox = () => null,
  machineLabel = () => 'its machine',
}: DispatchResultsOptions) {
  const filePath = path.join(dataDir, FILE_NAME);

  const entries = new Map<string, DispatchEntry>();
  let stopped = false;
  const hub = createHubSubscription();
  const isOpenCodeConnected = () => globalEventHub.isConnected?.() ?? true;

  const pendingFor = (sessionId: string) => Array.from(entries.values()).filter((entry) => entry.sessionId === sessionId);
  const timers = createTickTimers({ quietMs, canRun: (sessionId) => !stopped && pendingFor(sessionId).length > 0 && isOpenCodeConnected(), run: (sessionId) => tick(sessionId) });
  const { arm } = timers;
  const failures = new Map<string, number>();
  const settleChecks = new Map<string, number>();
  const ticking = new Set<string>();

  const readFile = async () => {
    let raw;
    try {
      raw = await fs.promises.readFile(filePath, 'utf8');
    } catch (error) {
      if (parsedData(errorCodeSchema.safeParse(error))?.code === 'ENOENT') return [];
      throw error;
    }
    let stored: z.infer<typeof storedFileSchema> | null = null;
    let reason: unknown;
    try {
      stored = parsedData(storedFileSchema.safeParse(JSON.parse(raw)));
    } catch (error) {
      reason = (hasMessage(error) ? error.message : undefined) ?? String(error);
    }
    if (!stored) {
      const backup = `${filePath}.corrupt-${now()}`;
      await fs.promises.rename(filePath, backup).catch(() => undefined);
      console.warn(`[dispatch-results] file was unreadable and moved to ${backup}: ${reason === undefined ? 'not a dispatch results file' : reason}`);
      return [];
    }
    return stored.entries.map((entry) => parsedData(entrySchema.safeParse(entry))).filter((entry) => entry !== null);
  };

  const activityProbe = createSessionActivityProbe({ buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs: FETCH_TIMEOUT_MS, fetchImpl, signal: undefined });
  const busyHere = (sessionId: string) => timers.has(sessionId) || ticking.has(sessionId);
  const { load, register: saveRegistration, persist, flush } = createDispatchResultStore({ filePath, entries, readFile, version: FILE_VERSION, maxEntries: MAX_ENTRIES, readRunning: activityProbe.fetchActiveSessionStatuses, busyHere });

  const openCodeRequest = async <Schema extends z.ZodType>(fetchPath: string, schema: Schema, { method = 'GET', body, query }: {
    method?: string;
    body?: object;
    query?: Record<string, string>;
  } = {}) => {
    const base = buildOpenCodeUrl(fetchPath, '');
    const search = new URLSearchParams(query || {}).toString();
    const headers = { Accept: 'application/json', ...getOpenCodeAuthHeaders() };
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) };
    if (body) {
      Object.assign(headers, { 'Content-Type': 'application/json' });
      init.body = JSON.stringify(body);
    }
    const response = await fetchImpl(search ? `${base}?${search}` : base, init);
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw httpError(`OpenCode ${method} ${fetchPath} failed with ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`, response.status);
    }
    return parsedData(schema.safeParse(unwrapOpenCodeResponse(await response.json().catch(() => null))));
  };

  const readRecord = (sessionId: string) => openCodeRequest(`/api/session/${encodeURIComponent(sessionId)}`, sessionRecordSchema);

  const readWatchedSession = async (sessionId: string): Promise<WatchedSession | null> => {
    const statuses = await activityProbe.fetchActiveSessionStatuses();
    if (!statuses) return null;
    const readPage = () => openCodeRequest(`/api/session/${encodeURIComponent(sessionId)}/message`, messagePageSchema, {
      query: { limit: String(MESSAGE_PAGE_LIMIT), order: 'desc' },
    });
    try {
      const active = new Set(Object.keys(statuses));
      if (statuses[sessionId]) {
        const session = await readRecord(sessionId);
        return session ? { kind: 'running', title: session.title?.trim() ?? '', ownerId: ownerKeyOfSession(session), archived: Boolean(session.time?.archived), active, report: sessionReportMetadataSchema.safeParse(session.metadata).data ?? null } : null;
      }
      let page = await readPage();
      const session = page && await readRecord(sessionId);
      if (!page || !session) return null;
      const report = sessionReportMetadataSchema.safeParse(session.metadata).data ?? null;
      const reportAfterIdleId = report?.afterIdleId;
      if (reportAfterIdleId && !page.data.some((record) => parsedData(recordIdSchema.safeParse(record))?.id === reportAfterIdleId)) {
        page = await readPage();
      }
      if (!page) return null;
      const newestIdleId = page.data.map((record) => parsedData(idleRecordSchema.safeParse(record))?.id).find(Boolean) ?? null;
      return { kind: 'ended', title: session.title?.trim() ?? '', records: page.data, ownerId: ownerKeyOfSession(session), archived: Boolean(session.time?.archived), active, report, newestIdleId };
    } catch (error) {
      if (hasStatus(error) && error.status === 404) return { kind: 'deleted' };
      return null;
    }
  };

  const deliver = async (entry: DispatchEntry, message: DispatchResultMessage) => {
    if (entry.chosenByAuto) message = { ...message, metadata: { ...message.metadata, chosenByAuto: true } };
    if (entry.remoteOwner) return writeToOutbox(outbox(), entry, message, now()).then(() => 'delivered' as const);
    if (entry.messageId && await watchReports?.accept(entry.parentSessionId, entry.messageId, message, !entry.silent)) return 'delivered';
    const archived = await Promise.resolve(isSessionArchived(entry.parentSessionId)).catch(() => false);
    const resume = archived !== true && !entry.silent;
    try {
      await openCodeRequest(`/api/session/${encodeURIComponent(entry.parentSessionId)}/synthetic`, z.unknown().transform(() => undefined), {
        method: 'POST',
        body: { id: entry.messageId, ...message, delivery: 'steer', resume },
      });
      return 'delivered';
    } catch (error) {
      if (hasStatus(error) && error.status === 409) return 'delivered';
      if (hasStatus(error) && error.status === 404) {
        console.log(`[dispatch-results] dropping the result of ${entry.sessionId}: session ${entry.parentSessionId} no longer exists`);
        return 'parent-gone';
      }
      throw error;
    }
  };

  const nothingRunsSince = new Map<string, number>();
  const ownWork = createOwnWork({
    jobs: activityProbe,
    sources: ownWorkSources,
    dispatched: (sessionId, active) => [...new Set(Array.from(entries.values())
      .filter((entry) => !entry.remoteOwner && entry.parentSessionId === sessionId && (!entry.follow || active.has(entry.sessionId) || entry.held || entry.watching || entry.waiting))
      .map((entry) => entry.sessionId).concat(watchReports?.pendingChildren(sessionId) ?? []))],
    readShell: (shellId, directory) => readShell(shellId, directory),
  });

  const { readShell, readWork, boundWait } = createBoundWaitReads({
    fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs: FETCH_TIMEOUT_MS, activityProbe,
    readOwnWork: (sessionId, active) => ownWork.read(sessionId, active), entries: () => entries.values(),
  });

  const holdOrNotice = async (entry: DispatchEntry, hasNewTurn: boolean, active: ReadonlySet<string>): Promise<{ hold: number } | { notice: string; watch?: true; blocked?: true }> => {
    const work = await ownWork.read(entry.sessionId, active);
    const onlyWatching = !hasNewTurn && !entry.held;
    if (onlyWatching && (work === null || work.running.length > 0)) {
      nothingRunsSince.delete(entry.id);
      return { hold: waitCheckMs };
    }
    if (work?.waitsOnAnswer && !onlyWatching) return { notice: '', blocked: true };
    if (work === null) return { notice: '' };
    if (work.running.length === 0) {
      if (hasNewTurn) return { notice: '' };
      const since = nothingRunsSince.get(entry.id) ?? now();
      nothingRunsSince.set(entry.id, since);
      const left = since + waitGraceMs - now();
      return left > 0 ? { hold: left } : { notice: NOTHING_LEFT_NOTICE };
    }
    nothingRunsSince.delete(entry.id);
    const left = (entry.held?.since ?? now()) + WAIT_LIMIT_MS - now();
    if (left > 0) return { hold: Math.min(left, waitCheckMs) };
    return { notice: stillRunningNotice(work.running), watch: true };
  };

  const holdTurns = async (entry: DispatchEntry, turns: FollowedTurn[], cursor: string) => {
    entry.held = {
      since: entry.held?.since ?? now(),
      bodies: [...(entry.held?.bodies ?? []), ...turns.map((turn) => outcomeBody(turn.outcome, entry.sessionId))],
    };
    entry.afterIdleId = cursor;
    delete entry.watching;
    await persist([entry.id]);
  };

  const mint = async (entry: DispatchEntry, title: string, turns: FollowedTurn[], { notice, watch, blocked }: { notice: string; watch?: true; blocked?: boolean }) => {
    const target = turns.at(-1)?.idleId ?? entry.afterIdleId;
    entry.messageId = createMessageId(now());
    if (target) entry.targetIdleId = target;
    delete entry.watching;
    if (watch) entry.watching = true;
    entry.outgoing = buildDispatchResultMessage({ sessionId: entry.sessionId, title, ...combinedOutcome(turns, entry, notice), wakesLead: notice || blocked ? true : undefined });
    await persist([entry.id]);
  };

  const readInbox = (sessionId: string) => openCodeRequest(`/api/session/${encodeURIComponent(sessionId)}/inbox`, z.array(z.unknown())).catch(() => null);

  const statusDelivery = createStatusDelivery({
    now, waitCheckMs, waitGraceMs, settleRecheckMs, nothingRunsSince, persist, createMessageId, readShell, readInbox,
    readOwnWork: (sessionId, active) => ownWork.read(sessionId, active),
    buildMessage: buildDispatchResultMessage,
    postToChild: async (sessionId, body) => { await openCodeRequest(`/api/session/${encodeURIComponent(sessionId)}/synthetic`, z.unknown(), { method: 'POST', body }); },
    readChild: async (sessionId) => {
      const session = await readRecord(sessionId);
      return session && { ownerId: ownerKeyOfSession(session), permissions: session.permissions ?? [] };
    },
    writePermissions: async (sessionId, permissions) => {
      await openCodeRequest(`/api/session/${encodeURIComponent(sessionId)}`, z.unknown(), { method: 'PATCH', body: { permissions } });
    },
  });

  const upgrading = new Set<string>();
  const upgradeChild = async (entry: DispatchEntry) => {
    if (upgrading.has(entry.id)) return;
    upgrading.add(entry.id);
    await statusDelivery.upgradeChild(entry).catch((cause: unknown) => {
      console.warn(`[dispatch-results] could not give ${entry.sessionId} the report tool; next start retries:`, (hasMessage(cause) ? cause.message : undefined) ?? cause);
    }).finally(() => upgrading.delete(entry.id));
  };
  const upgradeChildren = () => {
    for (const entry of entries.values()) if (entry.follow) void upgradeChild(entry);
  };

  const retryLater = (sessionId: string) => {
    const count = (failures.get(sessionId) ?? 0) + 1;
    failures.set(sessionId, count);
    arm(sessionId, retryDelayMs(count));
  };

  const reconcileFollowers = (sessionId: string, ownerId: string | null) => {
    const changed: string[] = [];
    const kept = new Map<string, DispatchEntry>();
    const ordered = pendingFor(sessionId).sort((left, right) =>
      Number(Boolean(right.follow)) - Number(Boolean(left.follow)) ||
      Number(Boolean(right.messageId)) - Number(Boolean(left.messageId)) ||
      left.dispatchedAt - right.dispatchedAt);
    for (const entry of ordered) {
      const owned = ownerId === ownerKeyOf(entry);
      if (!owned) {
        if (!entry.follow) continue;
        entries.delete(entry.id);
        changed.push(entry.id);
        console.log(`[dispatch-results] ${sessionId} no longer reports to ${entry.parentSessionId}`);
        continue;
      }
      const follower = kept.get(ownerKeyOf(entry));
      if (follower) {
        entries.delete(entry.id);
        changed.push(entry.id);
        continue;
      }
      if (!entry.follow) {
        entry.follow = true;
        changed.push(entry.id);
      }
      kept.set(ownerKeyOf(entry), entry);
    }
    return changed;
  };

  const parentIsBusy = createBusyParentGate(activityProbe);
  const sendFollowed = async (entry: DispatchEntry, title: string, records: unknown[]): Promise<'sent' | { hold: number; newTurn: false }> => {
    if (entry.silent && !entry.remoteOwner && !watchReports?.matches(entry.parentSessionId, entry.sessionId) && await parentIsBusy(entry)) {
      return { hold: Math.min(waitCheckMs, BUSY_PARENT_RECHECK_MS), newTurn: false };
    }
    const message = entry.outgoing
      ?? buildDispatchResultMessage({ sessionId: entry.sessionId, title, ...combinedOutcome(turnsAfter(records, entry, entry.targetIdleId), entry, '') });
    if (!message.metadata.assignment && entry.targetIdleId) message.metadata.assignment = measureAssignment(records, entry.targetIdleId);
    if (entry.closing) await persist([entry.id]);
    const result = await deliver(entry, message);
    nothingRunsSince.delete(entry.id);
    if (entry.interim && result !== 'parent-gone') {
      delete entry.interim;
      delete entry.messageId;
      delete entry.outgoing;
      await persist([entry.id]);
      console.log(`[dispatch-results] told ${entry.parentSessionId} that the wait of ${entry.sessionId} is far past its estimate`);
      return 'sent' as const;
    }
    const cursor = entry.targetIdleId ?? turnsAfter(records, entry).at(-1)?.idleId;
    if (entry.closing || result === 'parent-gone' || !cursor) {
      entries.delete(entry.id);
    } else {
      entry.afterIdleId = cursor;
      delete entry.awaitingTurn;
      delete entry.messageId;
      delete entry.targetIdleId;
      delete entry.held;
      delete entry.outgoing;
      delete entry.silent;
    }
    await persist([entry.id]);
    console.log(`[dispatch-results] delivered the ${message.metadata.state} result of ${entry.sessionId} to ${entry.parentSessionId}`);
    return 'sent' as const;
  };

  const deliverFollowedTurns = async (entry: DispatchEntry, watched: Extract<WatchedSession, { kind: 'ended' }>): Promise<'sent' | 'nothing' | { hold: number; newTurn: boolean }> => {
    if (!entry.messageId) {
      const turns = turnsAfter(watched.records, entry);
      const target = turns.at(-1);
      const byStatus = await statusDelivery.decide(entry, watched, turns);
      if (byStatus !== 'legacy' && byStatus !== 'minted') return byStatus;
      if (byStatus === 'legacy') {
        if (!target && !entry.held && !entry.watching) return 'nothing';
        const verdict = turns.every(({ outcome }) => outcome.state === 'completed')
          ? await holdOrNotice(entry, target !== undefined, watched.active)
          : { notice: '' };
        if ('hold' in verdict) {
          if (target) await holdTurns(entry, turns, target.idleId);
          return { ...verdict, newTurn: target !== undefined };
        }
        await mint(entry, watched.title, turns, verdict);
      }
    }
    return sendFollowed(entry, watched.title, watched.records);
  };

  const releaseWhileRunning = async (entry: DispatchEntry, { title, active }: Extract<WatchedSession, { kind: 'running' }>) => {
    if (!entry.held) return undefined;
    if (!entry.messageId) {
      const left = entry.held.since + WAIT_LIMIT_MS - now();
      const asks = (await ownWork.read(entry.sessionId, active))?.waitsOnAnswer === true;
      if (left > 0 && !asks) return Math.min(left, waitCheckMs);
      await mint(entry, title, [], { notice: left > 0 ? '' : NEXT_TURN_NOTICE, blocked: asks });
    }
    if (entry.outgoing && await sendFollowed(entry, title, []) !== 'sent') return Math.min(waitCheckMs, BUSY_PARENT_RECHECK_MS);
    return undefined;
  };

  const releaseBeforeDropping = async (sessionId: string, { ownerId, title, archived }: Extract<WatchedSession, { kind: 'running' | 'ended' }>) => {
    for (const entry of pendingFor(sessionId)) {
      const takenOver = Boolean(entry.remoteOwner && entry.follow) && !archived;
      if ((!entry.held && !takenOver) || ownerKeyOf(entry) === ownerId) continue;
      if (!entry.messageId && takenOver) {
        entry.closing = true;
        entry.messageId = createMessageId(now());
        entry.outgoing = takeoverMessage(entry, title, machineLabel());
      } else if (!entry.messageId) await mint(entry, title, [], { notice: '' });
      if (entry.outgoing) await sendFollowed(entry, title, []);
    }
  };

  const { readTeam, flushWhenNobodyWorks } = createTeamStanding({
    watchReports, readRemoteTeam, entries, load, readInbox,
    readRunning: activityProbe.fetchActiveSessionStatuses,
    isUnsettled: (sessionId) => ticking.has(sessionId) || timers.hasEvent(sessionId),
    isStopped: () => stopped,
  });

  async function tick(sessionId: string): Promise<void> {
    if (stopped || !isOpenCodeConnected() || pendingFor(sessionId).length === 0) return;
    if (ticking.has(sessionId)) return arm(sessionId);
    ticking.add(sessionId);
    const parents = new Set(pendingFor(sessionId).filter((entry) => !entry.remoteOwner).map((entry) => entry.parentSessionId));
    try {
      for (const entry of pendingFor(sessionId)) if (entry.outgoing && await sendFollowed(entry, '', []) !== 'sent') arm(sessionId, Math.min(waitCheckMs, BUSY_PARENT_RECHECK_MS));
      const watched = await readWatchedSession(sessionId);
      if (watched === null) return retryLater(sessionId);
      if (watched.kind !== 'deleted') await releaseBeforeDropping(sessionId, watched);
      if (watched.kind !== 'deleted') {
        const following = new Set(pendingFor(sessionId).filter((entry) => entry.follow).map((entry) => entry.id));
        await persist(reconcileFollowers(sessionId, watched.ownerId));
        for (const entry of pendingFor(sessionId)) if (entry.follow && !following.has(entry.id)) void upgradeChild(entry);
      }
      if (watched.kind === 'ended') for (const entry of pendingFor(sessionId)) await statusDelivery.sendSavedCheckIn(entry, watched);
      let holdMs: number | undefined;
      if (watched.kind === 'running') {
        for (const entry of pendingFor(sessionId)) {
          const held = await releaseWhileRunning(entry, watched);
          const wait = entry.follow && entries.has(entry.id) ? await statusDelivery.watchOpenTurn(entry, watched, () => sendFollowed(entry, watched.title, [])) : undefined;
          for (const left of [held, wait]) if (left !== undefined) holdMs = Math.min(holdMs ?? left, left);
        }
        failures.delete(sessionId);
        if (holdMs !== undefined) timers.poll(sessionId, holdMs);
        return;
      }

      let waiting = false;
      if (watched.kind === 'ended') {
        for (const entry of pendingFor(sessionId).filter((candidate) => candidate.follow)) {
          let deliveries = 0;
          while (deliveries < MAX_FOLLOWED_DELIVERIES && entries.has(entry.id)) {
            const result = await deliverFollowedTurns(entry, watched);
            if (result === 'sent') {
              deliveries += 1;
              continue;
            }
            if (result === 'nothing') waiting ||= deliveries === 0;
            else {
              holdMs = Math.min(holdMs ?? result.hold, result.hold);
              waiting ||= !result.newTurn && deliveries === 0;
            }
            break;
          }
        }
      }

      const ready: ReadyResult[] = [];
      for (const entry of pendingFor(sessionId).filter((candidate) => watched.kind === 'deleted' || !candidate.follow)) {
        const outcome = watched.kind === 'deleted'
          ? DELETED_OUTCOME
          : readDispatchOutcome(watched.records, entry.dispatchedAt, entry.afterIdleId);
        if (outcome) ready.push({ entry, outcome });
        else waiting = true;
      }

      const unsent = ready.filter(({ entry }) => !entry.messageId || (entry.remoteOwner && !entry.closing));
      if (unsent.length > 0) {
        const minted = new Map<string, string>();
        for (const { entry } of unsent) {
          let messageId = minted.get(entry.parentSessionId);
          if (messageId === undefined) {
            messageId = createMessageId(now());
            minted.set(entry.parentSessionId, messageId);
          }
          entry.messageId ??= messageId;
          if (entry.remoteOwner) entry.closing = true;
        }
        await persist(unsent.map(({ entry }) => entry.id));
      }

      const deliveries = new Map<string | undefined, [ReadyResult, ...ReadyResult[]]>();
      for (const item of ready) deliveries.set(item.entry.messageId, [...(deliveries.get(item.entry.messageId) ?? []), item]);
      for (const group of deliveries.values()) {
        const { entry, outcome } = group.find((item) => item.outcome.text) ?? group[0];
        const held = group.flatMap((item) => item.entry.held?.bodies ?? []);
        const message = buildDispatchResultMessage({
          sessionId,
          title: watched.kind === 'ended' ? watched.title : '',
          outcome,
          body: held.length > 0 ? joinBodies([...held, outcomeBody(outcome, sessionId)], sessionId) : outcomeBody(outcome, sessionId),
        });
        if (watched.kind === 'ended') message.metadata.assignment = measureAssignment(watched.records);
        await deliver(entry, message);
        for (const item of group) entries.delete(item.entry.id);
        await persist(group.map(({ entry }) => entry.id));
        console.log(`[dispatch-results] delivered the ${outcome.state} result of ${sessionId} to ${entry.parentSessionId}`);
      }
      failures.delete(sessionId);

      if (holdMs !== undefined) timers.poll(sessionId, holdMs);
      if (!waiting) {
        settleChecks.delete(sessionId);
        return;
      }
      const spent = settleChecks.get(sessionId) ?? 0;
      if (spent < SETTLE_RECHECKS) {
        settleChecks.set(sessionId, spent + 1);
        arm(sessionId, Math.min(settleRecheckMs, holdMs ?? settleRecheckMs));
      }
    } catch (error) {
      console.warn(`[dispatch-results] delivering the result of ${sessionId} failed:`, (hasMessage(error) ? error.message : undefined) ?? error);
      retryLater(sessionId);
    } finally {
      ticking.delete(sessionId);
      for (const parent of parents) void flushWhenNobodyWorks(parent);
    }
  }

  const reconcileAll = ({ resetRetries = false } = {}) => {
    if (stopped || !isOpenCodeConnected()) return;
    statusDelivery.forgetShellChecks();
    upgradeChildren();
    for (const sessionId of new Set(Array.from(entries.values(), (entry) => entry.sessionId))) {
      const hadFailure = resetRetries && failures.delete(sessionId);
      if (hadFailure || !timers.has(sessionId)) arm(sessionId);
    }
  };

  const register = async ({ parentSessionId, sessionId, dispatchedAt, afterIdleId, remoteOwner, follow, chosenByAuto }: DispatchRegistration) => {
    const parent = parsedData(sessionIdSchema.safeParse(parentSessionId));
    const watched = parsedData(sessionIdSchema.safeParse(sessionId));
    if (!parent || !watched) throw new TypeError('parentSessionId and sessionId must be session ids');
    if (parent === watched) throw new TypeError('a session cannot return its result to itself');
    const at = parsedData(timeSchema.safeParse(dispatchedAt));
    if (at === null) throw new TypeError('dispatchedAt must be a timestamp');
    await load();
    const entry: DispatchEntry = { id: `dispatch-${now()}-${Math.random().toString(36).slice(2, 9)}`, parentSessionId: parent, sessionId: watched, dispatchedAt: at, awaitingTurn: true };
    if (remoteOwner) entry.remoteOwner = remoteEntryOwnerSchema.parse(remoteOwner);
    if (follow) entry.follow = true;
    if (chosenByAuto) entry.chosenByAuto = true;
    const baseline = afterIdleSchema.safeParse(afterIdleId);
    if (afterIdleId !== undefined && baseline.success) entry.afterIdleId = baseline.data;
    const registration = await saveRegistration(entry);
    arm(watched);
    return registration;
  };

  const processPayload = (payload: z.infer<typeof dispatchEventSchema>) => {
    if (stopped) return;

    if (payload.type === 'session.metadata.updated') {
      const { sessionID, metadata } = payload.properties;
      const owner = ownerKeyOfSession({ metadata });
      const reportedAt = sessionReportMetadataSchema.safeParse(metadata).data?.at ?? 0;
      if (pendingFor(sessionID).some((entry) => (entry.remoteOwner && entry.follow && ownerKeyOf(entry) !== owner)
        || reportedAt > Math.max(entry.reportAt ?? 0, entry.episode?.openTurn ?? 0, entry.dispatchedAt))) arm(sessionID);
      return;
    }

    const deleted = parsedData(deletedEventSchema.safeParse(payload));
    if (deleted) {
      const deletedSessionId = deleted.properties.sessionID;
      const changed: string[] = [];
      for (const entry of entries.values()) {
        if (entry.parentSessionId === deletedSessionId && !entry.remoteOwner) {
          entries.delete(entry.id);
          changed.push(entry.id);
        }
      }
      persist(changed).catch(() => undefined);
      arm(deletedSessionId);
      return;
    }

    const archived = parsedData(archivedEventSchema.safeParse(payload));
    if (archived) {
      arm(archived.properties.sessionID);
      return;
    }

    const status = parsedData(statusEventSchema.safeParse(payload));
    if (!status) return;
    const sessionId = status.properties.sessionID;
    if (pendingFor(sessionId).length === 0) return;
    if (status.properties.status.type === 'idle') {
      settleChecks.delete(sessionId);
      arm(sessionId);
    } else {
      const pending = pendingFor(sessionId);
      for (const entry of pending) nothingRunsSince.delete(entry.id);
      if (pending.some((entry) => entry.follow) && timers.hasEvent(sessionId)) return;
      timers.clear(sessionId);
      const deadlines = pending.flatMap((entry) => [...(entry.held ? [entry.held.since + WAIT_LIMIT_MS] : []), ...openTurnDeadline(entry)]);
      if (deadlines.length > 0) timers.poll(sessionId, Math.min(waitCheckMs, ...deadlines.map((at) => at - now())));
    }
  };

  const start = () => {
    const unsubscribe = hub.attach(globalEventHub, {
      onPayload: (payload) => { if (isDispatchEvent(payload)) processPayload(payload); },
      onConnect: () => reconcileAll({ resetRetries: true }),
    });
    void load()
      .then(() => {
        if (entries.size > 0) console.log(`[dispatch-results] restored ${entries.size} pending result(s)`);
        reconcileAll();
      })
      .catch((cause: unknown) => {
        console.warn('[dispatch-results] failed to load pending results:', (hasMessage(cause) ? cause.message : undefined) ?? cause);
      });
    return unsubscribe;
  };

  const unregister = async (id: string) => {
    const entry = entries.get(id);
    if (!entry) return;
    entries.delete(id);
    await persist([id]);
    if (pendingFor(entry.sessionId).length === 0) timers.clear(entry.sessionId);
    if (!entry.remoteOwner) void flushWhenNobodyWorks(entry.parentSessionId);
  };

  const stop = () => {
    stopped = true;
    hub.stop();
    timers.stop();
  };

  return {
    load,
    prepareTakeover: createTakeoverReporter({
      outbox, machineLabel, now,
      hasFollower: async (sessionId, ownerKey) => {
        await load();
        return pendingFor(sessionId).some((entry) => entry.follow && ownerKeyOf(entry) === ownerKey);
      },
    }),
    register,
    unregister,
    readTeam,
    flushWhenNobodyWorks,
    processPayload,
    start,
    stop,
    readWork,
    boundWait,
    pending: () => Array.from(entries.values()).sort((left, right) => left.dispatchedAt - right.dispatchedAt),
    flush,
  };
}
