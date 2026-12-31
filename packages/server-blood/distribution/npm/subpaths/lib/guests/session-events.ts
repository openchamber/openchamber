import { randomUUID } from 'node:crypto';
import * as sdk from '@openchamber/sdk';
import type { GuestSessionEventType, GuestSessionLinkedItem, GuestSessionTitleContent } from '@openchamber/sdk';
import { sessionEventResultSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';
import { binding } from '../../native.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { sessionParentId } from '../session-lineage.js';
import { isString } from '../shared/object-guards.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import type { GuestRecord } from '../../../contracts/lib/guests/contracts.js';
import type * as Events from '../../../contracts/lib/guests/session-events-contracts.js';
import type * as API from '../../../contracts/lib/guests/session-events.js';
import type { SessionReadFetch } from '../../../contracts/lib/opencode/session-activity.js';

export const SESSION_EVENT_FAILURE_BACKOFF_MS = 30000;
export const SESSION_EVENT_IDLE_DEDUPE_MS = 5000;
export const SESSION_EVENT_ARCHIVE_DEDUPE_MS = 5000;
const pendingMax = sdk.SESSION_EVENT_PENDING_MAX;
type Subscriber = Events.SessionEventSubscriber;
type Prepared = Events.PreparedSessionEvent[] | undefined;
type Queue = Events.SessionEventQueue;
type RecordValue = JsonObject | JsonValue[] | null;
type Turn = { payload: JsonValue; directory: string; sessionId: string | null; admitted: boolean };
const field = binding<(value: Events.StoredMetadata | RecordValue, ...path: string[]) => JsonValue | undefined>('spaces.eventField');
const linksOf = binding<(metadata: Events.StoredMetadata) => GuestSessionLinkedItem[]>('spaces.eventLinks');
const askOf = binding<(form: JsonValue) => Events.SessionEventAsk>('spaces.eventAsk');
const finite = z.number();
const string = (value: JsonValue | undefined) => isString(value) ? value : '';
const container = (value: JsonValue | undefined) => value instanceof Object ? value : null;
const property = ({ payload }: Turn, ...path: string[]) => field(payload, 'properties', ...path);
const titleOf = (record: RecordValue) => string(field(record, 'title')) || null;
const directoryOf = (record: RecordValue) => string(field(record, 'location', 'directory')) || null;
const detailOf = <Failure,>(error: Failure) => error instanceof Error ? error.message : error;
const codeOf = <Failure,>(error: Failure) => error instanceof Error && 'code' in error ? error.code : undefined;
const announced = new Set(['session.idle', 'session.error', 'permission.asked', 'form.created', 'openchamber:page-waiting', 'session.created',
  'session.deleted', 'session.status', 'session.archived', 'openchamber:session-archived']);

export const isSessionEventSubscriber: typeof API.isSessionEventSubscriber = (guest: GuestRecord | null | undefined): guest is Subscriber => {
  if (!guest || guest.enabled === false || !Array.isArray(guest.sessionEvents?.events)) return false;
  const granted = Array.isArray(guest.capabilityGrants) ? guest.capabilityGrants : [];
  return granted.includes('service') && sdk.isGuestApproved({ requested: sdk.requestedGuestCapabilities(guest), granted });
};
const readsTranscript = ({ sessionEvents, capabilityGrants }: Subscriber) => sessionEvents.content === true && capabilityGrants.includes('transcript');
function resultOf(body: string) {
  try { return sessionEventResultSchema.safeParse(JSON.parse(body)).data; } catch { return undefined; }
}
class Recent<K, V> extends Map<K, V> {
  override set(key: K, value: V) {
    const oldest = this.size >= 2000 ? this.keys().next() : null;
    if (oldest && !oldest.done) this.delete(oldest.value);
    return super.set(key, value);
  }
}

export const createExtensionSessionEvents: typeof API.createExtensionSessionEvents = ({
  listGuests, proxyServiceRequest, persistPath, buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, fetchLastAssistantMessageText,
  fetchImpl = (...args) => fetch(...args), readSessionMetadata, isInAutoReview = () => false, now = Date.now,
  timers = { setTimeout, clearTimeout }, createId = randomUUID, warn = (...args) => console.warn(...args),
}) => {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const read: SessionReadFetch = async (url, init = {}) => {
    signal.throwIfAborted();
    return fetchImpl(url, { ...init, signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal });
  };
  const activity = createSessionActivityProbe({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl: read, timeoutMs: 2000, knownWalkLink });
  const asks = new Recent<string, Set<string>>();
  const delays = new Map<string, ReturnType<typeof setTimeout>>();
  const permissions = new Recent<string, true>();
  const turns = new Recent<string, { at?: number }>();
  const parents = new Recent<string | null, Events.SessionParentCacheEntry>();
  const busy = new Recent<string, true>();
  const archived = new Recent<string, number>();
  const queues = new Map<string, Queue>();
  const preparations: Events.SessionEventPreparation[] = [];
  let overflowed = false;
  const report = <Failure,>(error: Failure) => warn('[session-events] an event could not be handled:', detailOf(error));

  function open(sessionId: string, key: string) {
    const current = asks.get(sessionId) ?? new Set();
    if (!current.size) asks.set(sessionId, current);
    current.add(key);
  }
  function settle(sessionId: string, matches: (key: string) => boolean) {
    const current = asks.get(sessionId);
    for (const key of current ?? []) if (matches(key)) current?.delete(key);
    if (!current?.size) asks.delete(sessionId);
  }
  function cancel(key: string) {
    timers.clearTimeout(delays.get(key));
    delays.delete(key);
  }
  function clearPermissions(sessionId: string) {
    settle(sessionId, key => key.startsWith('permission:'));
    for (const key of [...delays.keys()]) if (key.startsWith(`${sessionId}:`)) cancel(key);
  }
  async function loadSession(sessionId: string | null): Promise<RecordValue> {
    try {
      const response = await read(buildOpenCodeUrl(`/api/session/${encodeURIComponent(String(sessionId))}`, ''), {
        method: 'GET', headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() }, signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) return null;
      const body: JsonValue = JSON.parse(await response.text());
      return container(unwrapOpenCodeResponse(body));
    } catch { return null; }
  }
  async function metadataOf(sessionId: string | null) {
    if (signal.aborted) return null;
    try { return await readSessionMetadata?.(sessionId) ?? null; } catch { return null; }
  }
  async function hasWork(sessionId: string) {
    try {
      const statuses = await activity.fetchActiveSessionStatuses();
      return !signal.aborted && statuses !== null && await activity.hasWorkingChildren(sessionId, statuses) === true;
    } catch { return false; }
  }
  async function subscribers(type: GuestSessionEventType) {
    if (signal.aborted) return [];
    try {
      const guests = await listGuests();
      return Array.isArray(guests) ? guests.filter(isSessionEventSubscriber).filter(guest => guest.sessionEvents.events.includes(type)) : [];
    } catch (error) {
      warn('[session-events] the extension catalog could not be read:', detailOf(error));
      return [];
    }
  }
  async function sessionRecord(sessionId: string | null, fresh: boolean) {
    const cached = parents.get(sessionId);
    if (cached?.pending) return cached.pending;
    if (cached && !fresh && now() - cached.at <= 60000) return null;
    const loading = { at: now(), pending: loadSession(sessionId) };
    parents.set(sessionId, loading);
    const record = await loading.pending;
    if (parents.get(sessionId) === loading) {
      parents.delete(sessionId);
      if (record) parents.set(sessionId, { at: now(), parentId: sessionParentId(record), directory: directoryOf(record) });
    }
    return record;
  }
  async function announce(type: GuestSessionEventType, turn: Turn, contentOf: Events.SessionEventAnnouncement['contentOf'],
    detail: Pick<Events.SessionEventAnnouncement, 'permission' | 'question'> = {}, targets?: Subscriber[]): Promise<Prepared> {
    const guests = targets ?? await subscribers(type);
    if (!guests.length || signal.aborted) return;
    const { payload, sessionId } = turn;
    const full = guests.some(readsTranscript);
    const record = await sessionRecord(sessionId, full);
    if (signal.aborted) return;
    const known = parents.get(sessionId);
    const parentId = record ? sessionParentId(record) : known?.parentId ?? null;
    const linked = linksOf(await metadataOf(sessionId));
    if (signal.aborted) return;
    const outer = turn.directory === 'global' ? '' : turn.directory;
    const event: Events.SessionEventRequest['event'] = {
      id: string(field(payload, 'id')) || `oc-${createId()}`, type,
      at: finite.safeParse(field(payload, 'created')).data ?? now(), session: { id: sessionId, parentId },
      project: { directory: string(property(turn, 'directory')) || outer || directoryOf(record) || parents.get(sessionId)?.directory || null },
      linked, ...detail,
    };
    const content = full ? await contentOf(record) : null;
    if (signal.aborted) return;
    return guests.map(guest => {
      const request: Events.SessionEventRequest = { v: sdk.SESSION_EVENTS_WIRE_VERSION, requestId: createId(), event };
      if (content && readsTranscript(guest)) request.content = content;
      return { guest, type, body: JSON.stringify(request) };
    });
  }

  function fail(queue: Queue, type: string, reason: string) {
    queue.items.length = 0;
    queue.backoffUntil = now() + SESSION_EVENT_FAILURE_BACKOFF_MS;
    warn(`[session-events] ${queue.guest.id}: delivering ${type} failed (${reason}); its events are dropped for the next 30 s`);
  }
  async function explain<Failure>(queue: Queue, error: Failure) {
    if (queue.warnedNoService) return;
    const guests = await listGuests().catch(() => null);
    if (!Array.isArray(guests) || !guests.some(guest => guest.id === queue.guest.id && isSessionEventSubscriber(guest))) return;
    queue.warnedNoService = true;
    warn(`[session-events] ${queue.guest.id}: its service cannot be started (${detailOf(error)}); no event reaches it until that is fixed`);
  }
  async function deliver(queue: Queue, { type, body }: Queue['items'][number]) {
    const { id, name, packageRoot, service, capabilityGrants } = queue.guest;
    let answer: Awaited<ReturnType<typeof proxyServiceRequest>>;
    try {
      answer = await proxyServiceRequest({
        guestId: id, guestName: name, packageRoot, service, granted: capabilityGrants, persistPath, method: 'POST', path: sdk.SESSION_EVENTS_PATH, body,
        timeoutMs: sdk.SESSION_EVENT_TIMEOUT_MS, idleStopMs: sdk.SESSION_EVENTS_IDLE_MS, signal, responseMax: 4096,
      });
    } catch (error) {
      const code = codeOf(error);
      if (code !== 'NO_SERVICE' && code !== 'DISABLED' && code !== 'CANCELLED') return fail(queue, type, `${code ?? 'error'}: ${detailOf(error)}`);
      queue.items.length = 0;
      if (code === 'NO_SERVICE') await explain(queue, error);
      return;
    }
    const result = answer.status === 200 ? resultOf(answer.body) : undefined;
    if (!result) return fail(queue, type, `HTTP ${answer.status} with an unexpected body`);
    if (!result.ok) return fail(queue, type, `the service answered "${result.error}"`);
    queue.warnedNoService = false;
  }
  async function pump(queue: Queue) {
    if (queue.running) return;
    queue.running = true;
    try {
      for (let item = queue.items.shift(); item && !signal.aborted; item = queue.items.shift()) await deliver(queue, item);
    } finally { Object.assign(queue, { running: false, warnedFull: false }); }
  }
  function enqueue({ guest, type, body }: Events.PreparedSessionEvent) {
    const queue: Queue = queues.get(guest.id) ?? { guest, items: [], running: false, backoffUntil: 0, warnedFull: false, warnedNoService: false };
    queues.set(guest.id, queue);
    queue.guest = guest;
    if (queue.backoffUntil > now()) return;
    if (queue.items.length < pendingMax) {
      queue.items.push({ type, body });
      void pump(queue).catch(report);
    } else if (!queue.warnedFull) {
      queue.warnedFull = true;
      warn(`[session-events] ${guest.id}: more than ${pendingMax} events are waiting for its service; newer ones are dropped until it catches up`);
    }
  }
  function prepare(run: (admitted: boolean) => Promise<Prepared>) {
    if (signal.aborted) return;
    if (preparations.length > pendingMax) {
      if (!overflowed) warn(`[session-events] more than ${pendingMax} events are waiting for preparation; newer announcements are dropped until it catches up`);
      overflowed = true;
      run(false).catch(report);
      return;
    }
    const entry: Events.SessionEventPreparation = { items: null };
    preparations.push(entry);
    void run(true).catch((error): Prepared => { report(error); return undefined; }).then(items => {
      entry.items = items ?? [];
      while (!signal.aborted && preparations[0]?.items) {
        for (const item of preparations.shift()?.items ?? []) enqueue(item);
        overflowed = false;
      }
    }).catch(report);
  }

  async function finished(turn: Turn) {
    const { sessionId } = turn;
    if (!sessionId) return;
    if (property(turn, 'aborted') === true) {
      asks.delete(sessionId);
      clearPermissions(sessionId);
      return;
    }
    if (!turn.admitted || asks.has(sessionId)) return;
    const at = now();
    const last = turns.get(sessionId) ?? {};
    if (last.at !== undefined && at - last.at < SESSION_EVENT_IDLE_DEDUPE_MS) return;
    if (!turns.has(sessionId)) turns.set(sessionId, last);
    last.at = at;
    let done = false;
    try {
      const targets = await subscribers('turn-finished');
      if (!targets.length || await hasWork(sessionId)) return;
      if (field(await metadataOf(sessionId), 'openchamber', 'goal', 'status') === 'active' || isInAutoReview(sessionId, at)) return;
      const prepared = await announce('turn-finished', turn, async record => {
        const max = sdk.SESSION_EVENT_REPLY_MAX;
        const text = await fetchLastAssistantMessageText(sessionId, undefined, max + 1);
        return { type: 'turn-finished', sessionTitle: titleOf(record), reply: text.slice(0, max), replyTruncated: text.length > max };
      }, {}, targets);
      done = true;
      return prepared;
    } finally { if (!done) delete last.at; }
  }
  async function failed(turn: Turn) {
    const { sessionId } = turn;
    if (!sessionId) return;
    asks.delete(sessionId);
    clearPermissions(sessionId);
    if (!turn.admitted) return;
    const error = (key: string) => string(property(turn, 'error', key));
    return announce('turn-failed', turn, async record => ({
      type: 'turn-failed', sessionTitle: titleOf(record), error: { type: error('type') || error('name') || 'Error', message: error('message') },
    }));
  }
  function permission(turn: Turn) {
    const { sessionId } = turn;
    const requestId = string(property(turn, 'id'));
    if (!sessionId || !requestId) return;
    const ask = `permission:${requestId}`;
    const key = `${sessionId}:${requestId}`;
    open(sessionId, ask);
    if (!turn.admitted || permissions.has(key) || delays.has(key) || signal.aborted) return;
    delays.set(key, timers.setTimeout(() => {
      delays.delete(key);
      prepare(async admitted => {
        if (!admitted || permissions.has(key) || !asks.get(sessionId)?.has(ask)) return;
        const targets = await subscribers('permission-asked');
        permissions.set(key, true);
        return announce('permission-asked', turn, async record => {
          const resources = property(turn, 'resources');
          const message = property(turn, 'message');
          return {
            type: 'permission-asked', sessionTitle: titleOf(record), action: string(property(turn, 'action')),
            resources: Array.isArray(resources) ? resources.filter(isString) : [],
            message: isString(message) ? message : null,
          };
        }, { permission: { requestId } }, targets);
      });
    }, 500));
  }
  function replied(turn: Turn) {
    const { sessionId } = turn;
    const requestId = string(property(turn, 'requestID'));
    if (!sessionId) return;
    if (!requestId) return clearPermissions(sessionId);
    settle(sessionId, key => key === `permission:${requestId}`);
    cancel(`${sessionId}:${requestId}`);
  }
  async function question(turn: Turn, ask: Events.SessionEventAsk) {
    if (!turn.sessionId) return;
    open(turn.sessionId, `${ask.kind}:${ask.id}`);
    if (!turn.admitted) return;
    return announce('question-asked', turn, async record => ({ type: 'question-asked', sessionTitle: titleOf(record), ask }),
      { question: { kind: ask.kind, id: ask.id } });
  }
  function answered({ sessionId }: Turn, kind: string, id: string) {
    if (sessionId && id) settle(sessionId, key => key === `${kind}:${id}`);
  }
  async function lifecycle(type: GuestSessionTitleContent['type'], turn: Turn) {
    if (turn.admitted) return announce(type, turn, async record => ({ type, sessionTitle: titleOf(record) }));
  }
  async function archive(turn: Turn) {
    const { sessionId } = turn;
    if (!sessionId || !turn.admitted) return;
    const last = archived.get(sessionId);
    if (last !== undefined && now() - last < SESSION_EVENT_ARCHIVE_DEDUPE_MS) return;
    archived.set(sessionId, now());
    return lifecycle('session-archived', turn);
  }
  async function status(turn: Turn) {
    const { sessionId } = turn;
    const state = property(turn, 'status', 'type');
    if (!sessionId) return;
    if (state === 'idle') busy.delete(sessionId);
    if (state !== 'busy') return;
    turns.delete(sessionId);
    if (busy.has(sessionId)) return;
    busy.set(sessionId, true);
    return lifecycle('turn-started', turn);
  }
  async function handle(type: JsonValue | undefined, turn: Turn): Promise<Prepared> {
    const { sessionId } = turn;
    const id = string(property(turn, 'info', 'id') ?? property(turn, 'sessionID'));
    if (type === 'session.idle' || type === 'session.error') {
      if (sessionId) busy.delete(sessionId);
      return type === 'session.idle' ? finished(turn) : failed(turn);
    }
    if (type === 'session.status') return status(turn);
    if (type === 'session.created') return lifecycle('session-created', turn);
    if (type === 'session.deleted') {
      const prepared = await lifecycle('session-deleted', turn);
      if (id) for (const map of [parents, busy, archived]) map.delete(id);
      return prepared;
    }
    if (type === 'session.archived') return archive(turn);
    if (type === 'openchamber:session-archived' && Number.isFinite(property(turn, 'archivedAt'))) return archive(turn);
    if (type === 'openchamber:session-archived' || type === 'session.unarchived') { if (sessionId) archived.delete(sessionId); }
    if (type === 'session.updated' || type === 'session.patched') parents.delete(id);
    if (type === 'permission.asked') permission(turn);
    if (type === 'permission.replied') replied(turn);
    if (type === 'form.settled') answered(turn, 'form', string(property(turn, 'formID')));
    if (type === 'openchamber:page-settled') answered(turn, 'page', string(property(turn, 'pageID')));
    if (type === 'form.created' && sessionId !== 'global') {
      const form = property(turn, 'form');
      if (form && string(field(form, 'id'))) return question(turn, askOf(form));
    }
    if (type === 'openchamber:page-waiting') {
      const page = string(property(turn, 'page', 'id'));
      if (page) return question(turn, { kind: 'page', id: page, title: string(property(turn, 'page', 'title')) });
    }
  }
  return {
    processPayload(payload, directory = '') {
      if (signal.aborted || !payload || !container(payload)) return;
      const type = field(payload, 'type');
      const run = (admitted: boolean) =>
        handle(type, { payload, directory, admitted, sessionId: string(field(payload, 'properties', 'sessionID')) || null });
      if (isString(type) && announced.has(type)) prepare(run);
      else run(true).catch(report);
    },
    async reconcile() {
      const guests = await listGuests().catch(() => null);
      if (guests === null) return;
      const current = new Map((Array.isArray(guests) ? guests : []).filter(isSessionEventSubscriber).map(guest => [guest.id, guest]));
      for (const [id, queue] of queues) {
        const guest = current.get(id);
        if (guest) Object.assign(queue, { guest, backoffUntil: 0, warnedNoService: false });
        else {
          queue.items.length = 0;
          queues.delete(id);
        }
      }
    },
    stop() {
      lifetime.abort();
      for (const key of [...delays.keys()]) cancel(key);
      for (const queue of queues.values()) queue.items.length = 0;
      preparations.length = 0;
      for (const map of [queues, parents, asks]) map.clear();
    },
  };
};
