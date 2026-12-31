import { readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { OpenCode } from '@opencode/client';
import { z } from 'zod';
import { binding } from '../../native.js';
import { hasProperties, isString } from '../shared/object-guards.js';
import { createHubSubscription } from '../event-stream/hub-subscription.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { heldCause, mergeAsked, owesAnswerNow } from './asked.js';
import { idleRecordSchema, measureAssignment } from './assignment.js';
import { entrySchema } from './dispatch-entry.js';
import { createRegistrationRecovery, dispatchReceipt } from './registration-recovery.js';
import { createProviderRecovery } from './provider-recovery.js';
import { createBoundWaitReads } from './bound-wait-reads.js';
import { BUSY_PARENT_RECHECK_MS, createBusyParentGate } from './busy-parent.js';
import { reportContext } from './context.js';
import { dispatchEventSchema } from './events.js';
import { followedMessage } from './followed-message.js';
import { advanceAfterDelivery, markAssignmentResult, retireEstimate, skipLeftover } from './follower-cursor.js';
import { buildDispatchResultMessage, createMessageId,
  type DispatchOutcome, type DispatchResultMessage } from './message.js';
import { createOwnWork, type OwnWork } from './own-work.js';
import { createParentDelivery } from './parent-delivery.js';
import { createTakeoverReporter, ownerKeyOf, ownerKeyOfSession, takeoverMessage } from './remote-owner.js';
import { sessionReportMetadataSchema } from './report.js';
import { combinedOutcome, DELETED_OUTCOME, joinBodies, NOTHING_LEFT_NOTICE, NEXT_TURN_NOTICE, outcomeBody,
  stillRunningNotice, WAIT_LIMIT_MS } from './result-text.js';
import { createStatusDelivery, type ChildMessage } from './status-delivery.js';
import { createDispatchResultStore } from './store.js';
import { createTeamStanding } from './team-standing.js';
import { createTickTimers } from './tick-timers.js';
import { latestIdleId, readDispatchOutcome, realIdleId, turnsAfter, withOlderRecords, type FollowedTurn } from './turns.js';
import type { createDispatchResultsRuntime as Create, DispatchEntry as Entry,
  DispatchResultsOptions, DispatchPermissionRule, WatchedSession } from '../../../contracts/lib/dispatch-results/runtime.js';
export type { DispatchEntry, DispatchPermissionRule, DispatchRegistration, DispatchResultsOptions, ParentMessage,
  WatchedSession } from '../../../contracts/lib/dispatch-results/runtime.js';
export { buildDispatchResultMessage, createMessageId, escapeAttribute, type DispatchOutcome, type DispatchResultMessage } from './message.js';

const id = z.string().min(1);
const stored = z.object({ entries: z.array(z.unknown()) });
const record = z.object({
  location: z.object({ directory: id }).optional().catch(undefined), title: z.string().optional(),
  time: z.object({ archived: z.number().nullish() }).optional(), metadata: z.unknown().optional(),
  permissions: z.array(z.json()).optional(),
});
const pageSchema = z.object({ data: z.array(z.unknown()), cursor: z.object({ next: z.string().nullish() }).optional().catch(undefined) });
const recordId = z.object({ id: z.string() });
type Entries = Map<string, Entry>;
type Ready = { entry: Entry; outcome: DispatchOutcome };
type Ended = Extract<WatchedSession, { kind: 'ended' }>;
type Delay = { hold: number; newTurn: boolean };
type Notice = { notice: string; blocked?: boolean; watch?: true; works?: boolean };
type Clock = () => number;
const select = binding<{
  (entries: Entries, session: string): Entry[];
  (entries: Entries, session: string, active: ReadonlySet<string>): string[];
}>('dispatch.select');
const reconcile = binding<(rows: Entry[], entries: Entries, owner: string | null, archived: boolean, key: typeof ownerKeyOf,
  refused: (row: Entry) => boolean, merge: typeof mergeAsked, removed: (row: Entry) => void) => string[]>('dispatch.reconcile');
const pendingEvent = binding<{
  (entries: Entries, session: string, mode: 'delete'): string[];
  (entries: Entries, session: string, mode: 'metadata', owner: string | null, at: number, key: typeof ownerKeyOf): boolean;
}>('dispatch.pendingEvent');
const allocate = binding<(ready: Ready[], createId: typeof createMessageId, now: Clock) => string[]>('dispatch.group');
const hold = binding<(entry: Entry, turns: FollowedTurn[], cursor: string, now: Clock, body: typeof outcomeBody) => void>('dispatch.hold');
const outstanding = binding<(entry: Entry, work: OwnWork | null, hasTurn: boolean, since: Map<string, number>,
  options: { now: Clock; waitCheckMs: number; waitGraceMs: number; limit: number; nothing: string; still: typeof stillRunningNotice }) =>
  { hold: number } | Notice>('dispatch.outstanding');
const helpers = { createMessageId, buildDispatchResultMessage, combinedOutcome, owesAnswerNow, heldCause };
const legacy = binding<(entry: Entry, turns: FollowedTurn[], flags: Notice, deps: typeof helpers & { now: Clock }, title: string) =>
  void>('dispatch.legacy');
const errorDetail = <T>(error: T) => hasProperties(error) ? error.message ?? error : error;
type Synthetic = ChildMessage | (DispatchResultMessage & { id: string; delivery: 'steer'; resume: boolean });
const retry = (count: number) => Math.min(60000, 2000 * 2 ** Math.max(0, count - 1));
const ordered = (a: Entry, b: Entry) => Number(!!b.follow) - Number(!!a.follow)
  || Number(!!b.messageId) - Number(!!a.messageId) || a.dispatchedAt - b.dispatchedAt;
const removed = (entry: Entry) => console.log(`[dispatch-results] ${entry.sessionId} no longer reports to ${entry.parentSessionId}`);
async function addContext(message: DispatchResultMessage, watched: Ended, idle: string) {
  const line = await watched.context(idle).catch(() => undefined);
  if (line) message.text = message.text.replace(/^(<openchamber-session [^\n]*>\n(?:Status: [^\n]+\n)?)/u, `$1${line}\n`);
}

function transport({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl = fetch }: DispatchResultsOptions) {
  const timeoutMs = 15000;
  const connection = { buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, timeoutMs };
  const probe = createSessionActivityProbe({ ...connection, signal: undefined });
  const route = (session: string) => `/api/session/${encodeURIComponent(session)}`;
  async function request<T extends z.ZodType>(path: string, schema: T, method = 'GET',
    body?: Synthetic | { permissions: DispatchPermissionRule[] }, query?: Record<string, string>) {
    const url = buildOpenCodeUrl(path, '');
    const search = new URLSearchParams(query).toString();
    const headers = { Accept: 'application/json', ...getOpenCodeAuthHeaders() };
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(timeoutMs) };
    if (body) {
      Object.assign(headers, { 'Content-Type': 'application/json' });
      init.body = JSON.stringify(body);
    }
    const response = await fetchImpl(search ? `${url}?${search}` : url, init);
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      const suffix = detail ? `: ${detail.slice(0, 200)}` : '';
      throw Object.assign(new Error(`OpenCode ${method} ${path} failed with ${response.status}${suffix}`), { status: response.status });
    }
    const parsed = schema.safeParse(unwrapOpenCodeResponse(await response.json().catch(() => null)));
    return parsed.success ? parsed.data : null;
  }
  const read = (session: string) => request(route(session), record);
  async function watched(session: string, pending: () => Entry[]): Promise<WatchedSession | null> {
    const statuses = await probe.fetchActiveSessionStatuses();
    if (!statuses) return null;
    const fetchPage = (cursor?: string) => request(`${route(session)}/message`, pageSchema, 'GET', undefined,
      cursor === undefined ? { limit: '50', order: 'desc' } : { limit: '50', cursor });
    try {
      const active = new Set(Object.keys(statuses));
      const busy = !!statuses[session];
      let page = busy ? null : await fetchPage();
      if (!busy && !page) return null;
      const data = await read(session);
      if (!data) return null;
      const report = sessionReportMetadataSchema.safeParse(data.metadata).data ?? null;
      const shared = { active, report, title: data.title?.trim() ?? '', archived: !!data.time?.archived,
        ownerId: ownerKeyOfSession({ metadata: data.metadata }) };
      if (!page) return { kind: 'running', ...shared };
      const baseline = report?.afterIdleId;
      if (baseline && !page.data.some(row => recordId.safeParse(row).data?.id === baseline)) page = await fetchPage();
      if (!page) return null;
      const records = await withOlderRecords(page, 50, pending().map(row => row.afterIdleId), fetchPage);
      if (!records) return null;
      const idle = records.map(row => idleRecordSchema.safeParse(row).data?.id).find(Boolean);
      const readings = new Map<string, Promise<string | undefined>>();
      const directory = data.location?.directory;
      return {
        kind: 'ended', ...shared, records, newestIdleId: idle ? realIdleId(records, idle) : null,
        async context(key) {
          const known = readings.get(key);
          if (known) return known;
          const client = directory ? OpenCode.make({
            baseUrl: new URL(buildOpenCodeUrl('/api/info', '')).origin,
            headers: { ...getOpenCodeAuthHeaders(), 'x-opencode-directory': encodeURIComponent(directory) }, fetch: fetchImpl,
          }) : undefined;
          const reading = reportContext(client, session, records, latestIdleId(records, key), 50);
          readings.set(key, reading);
          return reading;
        },
      };
    } catch (error) {
      return hasProperties(error) && error.status === 404 ? { kind: 'deleted' } : null;
    }
  }
  return {
    connection, probe, watched,
    readInbox: (session: string) => request(`${route(session)}/inbox`, z.array(z.unknown())).catch(() => null),
    async post(session: string, body: Synthetic) { await request(`${route(session)}/synthetic`, z.unknown(), 'POST', body); },
    async readChild(session: string) {
      const data = await read(session);
      return data && { ownerId: ownerKeyOfSession(data), permissions: data.permissions ?? [] };
    },
    async writePermissions(session: string, permissions: DispatchPermissionRule[]) {
      await request(route(session), z.unknown(), 'PATCH', { permissions });
    },
  };
}

export const createDispatchResultsRuntime: typeof Create = options => {
  const { watchReports, readRemoteTeam = async () => [], globalEventHub, dataDir, isSessionArchived = async () => false,
    now = Date.now, quietMs = 500, retryDelayMs = retry, settleRecheckMs = 2000, waitCheckMs = 60000,
    waitGraceMs = 30000, sharesFilesystem = () => false, ownWorkSources, outbox = () => null,
    machineLabel = () => 'its machine' } = options;
  const filePath = join(dataDir, 'dispatch-results.json');
  const entries: Entries = new Map();
  const pending = (session: string) => select(entries, session);
  const hub = createHubSubscription();
  let stopped = false;
  const connected = () => globalEventHub.isConnected?.() ?? true;
  const current = (row: Entry) => !stopped && entries.get(row.id) === row;
  const timers = createTickTimers({ quietMs, run: session => tick(session),
    canRun: session => !stopped && pending(session).length > 0 && connected() });
  const { arm } = timers;
  const ticking = new Set<string>();
  const upgrading = new Set<string>();
  const failures = new Map<string, number>();
  const checks = new Map<string, number>();
  const since = new Map<string, number>();
  const api = transport(options);
  const { probe, readInbox, readChild, writePermissions, post } = api;
  const readRunning = probe.fetchActiveSessionStatuses;
  const store = createDispatchResultStore({
    filePath, entries, version: 1, maxEntries: 200, readRunning, busyHere: session => timers.has(session) || ticking.has(session),
    async readFile() {
      const raw = await readFile(filePath, 'utf8').catch(error => {
        if (error?.code === 'ENOENT') return null;
        throw error;
      });
      if (raw === null) return [];
      let reason = 'not a dispatch results file';
      try {
        const snapshot = stored.safeParse(JSON.parse(raw)).data;
        if (snapshot) return snapshot.entries.flatMap(row => {
          const parsed = entrySchema.safeParse(row);
          return parsed.success ? [parsed.data] : [];
        });
      } catch (error) { reason = String(errorDetail(error)); }
      const backup = `${filePath}.corrupt-${now()}`;
      await rename(filePath, backup).catch(() => undefined);
      console.warn(`[dispatch-results] file was unreadable and moved to ${backup}: ${reason}`);
      return [];
    },
  });
  const { load, persist, flush } = store;
  const parent = createParentDelivery({ watchReports, outbox, now, isSessionArchived, isCurrent: current, persist, postToParent: post });
  const sendable = (session: string) => pending(session).filter(row => !parent.isRefused(row));
  const parentBusy = createBusyParentGate(probe);
  const work = createOwnWork({
    jobs: probe, sources: ownWorkSources, readShell: (shell, directory) => reads.readShell(shell, directory),
    dispatched: (session, active) => [...new Set([...select(entries, session, active), ...watchReports?.pendingChildren(session) ?? []])],
  });
  const readOwnWork = (session: string, active: ReadonlySet<string>): Promise<OwnWork | null> => work.read(session, active);
  const provider = createProviderRecovery({
    client: options.providerClient, watch: watchReports, now, entries, persist, arm, stopped: () => stopped,
    async hasWork(session, active) {
      const state = await readOwnWork(session, active);
      return !state || state.waitsOnAnswer || state.running.length > 0;
    },
  });
  const reads = createBoundWaitReads({ ...api.connection, sharesFilesystem, activityProbe: probe, readOwnWork, entries: () => entries.values() });
  const status = createStatusDelivery({
    now, waitCheckMs, waitGraceMs, settleRecheckMs, nothingRunsSince: since, persist, createMessageId, readShell: reads.readShell,
    readInbox, isCurrent: current, readOwnWork, buildMessage: buildDispatchResultMessage, postToChild: post, readChild, writePermissions,
  });
  const { checkTeam } = createTeamStanding({ watchReports, readRemoteTeam, entries, load, readInbox, readRunning,
    isUnsettled: session => ticking.has(session) || timers.hasEvent(session), isStopped: () => stopped });
  const deps = { ...helpers, now };
  const limits = { now, waitCheckMs, waitGraceMs, limit: WAIT_LIMIT_MS, nothing: NOTHING_LEFT_NOTICE, still: stillRunningNotice };
  const busyDelay = Math.min(waitCheckMs, BUSY_PARENT_RECHECK_MS);
  async function upgrade(row: Entry) {
    if (upgrading.has(row.id)) return;
    upgrading.add(row.id);
    try { await status.upgradeChild(row); }
    catch (error) { console.warn(`[dispatch-results] could not give ${row.sessionId} the report tool; next start retries:`, errorDetail(error)); }
    finally { upgrading.delete(row.id); }
  }
  function delay(session: string) {
    const count = (failures.get(session) ?? 0) + 1;
    failures.set(session, count);
    return retryDelayMs(count);
  }
  function schedule(session: string, interval?: number) {
    if (parent.hasRefused(session)) {
      const next = Math.min(delay(session), interval ?? Infinity);
      if (!timers.hasEvent(session)) arm(session, next);
    } else {
      failures.delete(session);
      if (interval !== undefined) timers.poll(session, interval);
    }
  }
  async function send(row: Entry, title: string, records: unknown[]): Promise<'sent' | 'aborted' | Delay> {
    if (retireEstimate(row)) {
      await persist([row.id]);
      return 'sent';
    }
    if (row.silent && !row.remoteOwner && !watchReports?.matches(row.parentSessionId, row.sessionId) && await parentBusy(row)) {
      return { hold: busyDelay, newTurn: false };
    }
    const message = followedMessage(row, title, records);
    if (row.closing) await persist([row.id]);
    const result = await parent.deliver(row, message);
    if (result === 'aborted') return result;
    if (message.metadata.status === 'done' || message.metadata.status === 'failed') delete row.provider;
    since.delete(row.id);
    const cursor = row.targetIdleId ?? turnsAfter(records, row).at(-1)?.idleId;
    if (!cursor || row.closing || row.lastMessage || result === 'parent-gone') entries.delete(row.id);
    else advanceAfterDelivery(row, cursor, message.metadata.status === 'done');
    await persist([row.id]);
    console.log(`[dispatch-results] delivered the ${message.metadata.state} result of ${row.sessionId} to ${row.parentSessionId}`);
    return 'sent';
  }
  async function follow(row: Entry, child: Ended): Promise<'nothing' | 'sent' | 'aborted' | Delay> {
    if (row.messageId) return send(row, child.title, child.records);
    const turns = turnsAfter(child.records, row);
    const target = turns.at(-1);
    const lead = !row.remoteOwner && await watchReports?.isLead(row.parentSessionId);
    if (skipLeftover(row, child, target, lead, watchReports)) {
      if (child.archived) entries.delete(row.id);
      await persist([row.id]);
      return 'nothing';
    }
    const verdict = await (child.archived ? status.mintArchived(row, child, turns) : status.decide(row, child, turns));
    if (!isString(verdict)) return verdict;
    if (verdict === 'nothing-owed') {
      entries.delete(row.id);
      since.delete(row.id);
      await persist([row.id]);
      return 'nothing';
    }
    if (verdict === 'legacy') {
      if (!target && !row.held && !row.watching) return 'nothing';
      const assess = !(lead && row.unreported) && !(target && owesAnswerNow(row, turns))
        && turns.every(turn => turn.outcome.state === 'completed');
      const decision = assess ? outstanding(row, await readOwnWork(row.sessionId, child.active), !!target, since, limits) : { notice: '' };
      if ('hold' in decision) {
        if (target) {
          hold(row, turns, target.idleId, now, outcomeBody);
          await persist([row.id]);
        }
        return { ...decision, newTurn: !!target };
      }
      legacy(row, turns, decision, deps, child.title);
    }
    if (row.outgoing && row.targetIdleId) await addContext(row.outgoing, child, row.targetIdleId);
    await persist([row.id]);
    return send(row, child.title, child.records);
  }
  async function refresh(session: string, child: Exclude<WatchedSession, { kind: 'deleted' }>) {
    for (const row of sendable(session)) {
      const takeover = row.remoteOwner && row.follow;
      if ((!row.held && !takeover) || ownerKeyOf(row) === child.ownerId) continue;
      if (!row.messageId) {
        if (takeover) {
          row.closing = true;
          row.messageId = createMessageId(now());
          row.outgoing = takeoverMessage(row, child.title, machineLabel());
        } else {
          legacy(row, [], { notice: '' }, deps, child.title);
          await persist([row.id]);
        }
      }
      if (row.outgoing) await send(row, child.title, []);
    }
    const rows = pending(session);
    const prior = new Set(rows.filter(row => row.follow).map(row => row.id));
    await persist(reconcile(rows.sort(ordered), entries, child.ownerId, child.archived, ownerKeyOf, parent.isRefused, mergeAsked, removed));
    for (const row of pending(session)) if (row.follow && !prior.has(row.id)) void upgrade(row);
  }
  async function running(session: string, child: Extract<WatchedSession, { kind: 'running' }>) {
    let interval: number | undefined;
    if (child.archived) {
      for (const row of pending(session)) since.delete(row.id);
    } else for (const row of sendable(session)) {
      if (row.held) {
        let next: number | undefined;
        if (!row.messageId) {
          const left = row.held.since + WAIT_LIMIT_MS - now();
          const blocked = (await readOwnWork(row.sessionId, child.active))?.waitsOnAnswer === true;
          if (left > 0 && !blocked) next = Math.min(left, waitCheckMs);
          else {
            legacy(row, [], { notice: left > 0 ? '' : NEXT_TURN_NOTICE, blocked, works: true }, deps, child.title);
            await persist([row.id]);
          }
        }
        if (next === undefined && row.outgoing && !isString(await send(row, child.title, []))) next = busyDelay;
        if (next !== undefined) interval = Math.min(interval ?? next, next);
      }
      if (row.follow && entries.has(row.id)) await status.watchOpenTurn(row, child);
    }
    schedule(session, interval);
  }
  async function deliverGroup(session: string, watched: Exclude<WatchedSession, { kind: 'running' }>, group: Ready[]) {
    const item = group.find(value => value.outcome.text) ?? group[0];
    if (!item) return;
    const { entry, outcome } = item;
    const held = group.flatMap(value => value.entry.held?.bodies ?? []);
    const reply = outcomeBody(outcome, session);
    const message = buildDispatchResultMessage({ sessionId: session, title: watched.kind === 'ended' ? watched.title : '',
      outcome, body: held.length ? joinBodies([...held, reply], session) : reply });
    await markAssignmentResult(entry, message, outcome, watchReports);
    if (watched.kind === 'ended') {
      message.metadata.assignment = measureAssignment(watched.records, watched.newestIdleId);
      if (watched.newestIdleId) await addContext(message, watched, watched.newestIdleId);
    }
    const rows = group.map(value => value.entry);
    if (await parent.deliver(entry, message, rows) === 'aborted') return 'aborted';
    for (const row of rows) entries.delete(row.id);
    await persist(rows.map(row => row.id));
    console.log(`[dispatch-results] delivered the ${outcome.state} result of ${session} to ${entry.parentSessionId}`);
  }
  async function tick(session: string): Promise<void> {
    if (stopped || !connected() || !pending(session).length) return;
    if (ticking.has(session)) return arm(session);
    ticking.add(session);
    const parents = new Set(pending(session).filter(row => !row.remoteOwner).map(row => row.parentSessionId));
    try {
      for (const row of pending(session)) {
        if (!row.outgoing) continue;
        const result = await send(row, '', []);
        if (result === 'aborted' && stopped) return;
        if (!isString(result)) arm(session, busyDelay);
      }
      const watched = await api.watched(session, () => pending(session));
      if (!watched) return arm(session, delay(session));
      if (watched.kind !== 'deleted') await refresh(session, watched);
      if (watched.kind !== 'deleted' && !watched.archived) {
        for (const row of sendable(session)) if (await provider.check(row, watched)) return;
      }
      if (watched.kind === 'running') return await running(session, watched);
      let interval: number | undefined;
      let waiting = false;
      if (watched.kind === 'ended') {
        if (!watched.archived) for (const row of sendable(session)) await status.sendSavedCheckIn(row, watched);
        for (const row of sendable(session).filter(candidate => candidate.follow)) {
          for (let count = 0; count < 5 && entries.has(row.id); count++) {
            const result = await follow(row, watched);
            if (result === 'sent') continue;
            if (result === 'aborted') {
              if (stopped) return;
            } else if (result === 'nothing') waiting ||= count === 0;
            else {
              interval = Math.min(interval ?? result.hold, result.hold);
              waiting ||= !result.newTurn && count === 0;
            }
            break;
          }
        }
      }
      const ready: Ready[] = [];
      for (const entry of sendable(session)) {
        if (watched.kind !== 'deleted' && entry.follow) continue;
        const outcome = watched.kind === 'deleted' ? DELETED_OUTCOME
          : readDispatchOutcome(watched.records, entry.dispatchedAt, entry.afterIdleId);
        if (outcome) ready.push({ entry, outcome });
        else waiting = true;
      }
      const changed = allocate(ready, createMessageId, now);
      if (changed.length) await persist(changed);
      const groups = new Map<string | undefined, Ready[]>();
      for (const item of ready) {
        const key = item.entry.messageId;
        const group = groups.get(key);
        if (group) group.push(item);
        else groups.set(key, [item]);
      }
      for (const group of groups.values()) if (await deliverGroup(session, watched, group) === 'aborted' && stopped) return;
      schedule(session, interval);
      if (!waiting) checks.delete(session);
      else {
        const count = checks.get(session) ?? 0;
        if (count < 3) {
          checks.set(session, count + 1);
          arm(session, Math.min(settleRecheckMs, interval ?? settleRecheckMs));
        }
      }
    } catch (error) {
      console.warn(`[dispatch-results] delivering the result of ${session} failed:`, errorDetail(error));
      arm(session, delay(session));
    } finally {
      parent.forgetRefused(session);
      ticking.delete(session);
      for (const owner of parents) checkTeam(owner);
    }
  }
  function resume(reset: boolean) {
    if (stopped || !connected()) return;
    for (const row of entries.values()) if (row.follow) void upgrade(row);
    for (const session of new Set(Array.from(entries.values(), row => row.sessionId))) {
      if ((reset && failures.delete(session)) || !timers.has(session)) arm(session);
    }
  }
  function processPayload(payload: z.infer<typeof dispatchEventSchema>) {
    if (stopped) return;
    const parsed = dispatchEventSchema.safeParse(payload);
    if (!parsed.success) return;
    const event = parsed.data;
    const session = event.properties.sessionID;
    switch (event.type) {
      case 'session.metadata.updated': {
        const { metadata } = event.properties;
        const owner = ownerKeyOfSession({ metadata });
        const at = sessionReportMetadataSchema.safeParse(metadata).data?.at ?? 0;
        if (pendingEvent(entries, session, 'metadata', owner, at, ownerKeyOf)) arm(session);
        return;
      }
      case 'session.deleted':
        void persist(pendingEvent(entries, session, 'delete')).catch(() => undefined);
        return arm(session);
      case 'session.archived': return arm(session);
      case 'session.status': {
        const rows = pending(session);
        if (!rows.length) return;
        if (event.properties.status.type === 'idle') {
          checks.delete(session);
          return arm(session);
        }
        for (const row of rows) since.delete(row.id);
        if (rows.some(row => row.follow) && timers.hasEvent(session)) return;
        timers.clear(session);
        const deadlines = rows.flatMap(row => row.held ? [row.held.since + WAIT_LIMIT_MS - now()] : []);
        if (deadlines.length) timers.poll(session, Math.min(waitCheckMs, ...deadlines));
      }
    }
  }
  async function admit(entry: Entry) {
    await load();
    const result = await store.register(entry);
    const saved = entries.get(result.id);
    if (saved) provider.track(saved);
    arm(entry.sessionId);
    return result;
  }
  const recovery = createRegistrationRecovery(dataDir, entrySchema, admit);
  let restored = false;
  return {
    load, flush, processPayload, checkTeam, readWork: reads.readWork, boundWait: reads.boundWait,
    setProviderReplacement: provider.setReplacement,
    pending: () => [...entries.values(), ...recovery.pending()].sort((a, b) => a.dispatchedAt - b.dispatchedAt),
    prepareTakeover: createTakeoverReporter({ outbox, machineLabel, now, async hasFollower(session, owner) {
      await load();
      return pending(session).some(row => row.follow && ownerKeyOf(row) === owner);
    } }),
    async register(input) { return admit(dispatchReceipt(input, now)); },
    deferRegistration: input => recovery.defer(dispatchReceipt(input, now)),
    registeredForHub(hub, parent, session) {
      const matches = (entry: Entry) => entry.remoteOwner?.hub === hub && entry.parentSessionId === parent && entry.sessionId === session;
      return restored && !recovery.pending().some(matches) && pending(session).some(entry => entry.follow && matches(entry));
    },
    async noteParentMessage({ parentSessionId, sessionId: session, dispatchedAt, remoteOwner, prompt, handoff }) {
      await load();
      const next = handoff && !remoteOwner ? { handoff, attempt: 0, progress: dispatchedAt } : undefined;
      if (await store.noteSent({ parentSessionId, sessionId: session, dispatchedAt, remoteOwner, asked: [prompt], provider: next })) {
        for (const row of pending(session)) provider.track(row);
        arm(session);
      }
    },
    async unregister(key) {
      const entry = entries.get(key);
      if (!entry) return;
      entries.delete(key);
      await persist([key]);
      if (!pending(entry.sessionId).length) timers.clear(entry.sessionId);
      if (!entry.remoteOwner) checkTeam(entry.parentSessionId);
    },
    start() {
      if (options.providerClient) provider.listen(globalEventHub);
      const detach = hub.attach(globalEventHub, {
        onPayload(value) {
          const parsed = dispatchEventSchema.safeParse(value);
          if (parsed.success) processPayload(parsed.data);
        },
        onConnect: () => resume(true),
      });
      void load().then(async () => {
        if (entries.size) console.log(`[dispatch-results] restored ${entries.size} pending result(s)`);
        for (const row of entries.values()) provider.track(row);
        resume(false);
        await recovery.restore();
        restored = true;
      }).catch(error => console.warn('[dispatch-results] failed to load pending results:', errorDetail(error)));
      return detach;
    },
    stop() {
      stopped = true;
      provider.stop();
      recovery.stop();
      hub.stop();
      timers.stop();
    },
  };
};
