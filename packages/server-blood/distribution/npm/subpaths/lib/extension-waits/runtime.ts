import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { WAITS_CHECK_BATCH_MAX, WAITS_CHECK_PATH, WAITS_START_PATH, WAITS_WIRE_VERSION, WAIT_REQUEST_TIMEOUT_MS,
  isGuestApproved, requestedGuestCapabilities, resolveWaitInterval, type WaitContribution } from '@openchamber/sdk';
import { waitArgsSchema, waitCheckResultSchema, waitStartResultSchema } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { hasProperties, isString } from '../shared/object-guards.js';
import { createHubSubscription } from '../event-stream/hub-subscription.js';
import { createOpenCodeRequest } from '../opencode/session-request.js';
import { createBuiltInWaits, isBuiltIn, isScript, type PreparedWait } from './builtin-waits.js';
import { applyCheckResults } from './check-results.js';
import { groupExtensionChecks, type WaitProvider } from './extension-check-groups.js';
import { sourceOf, toPublicWait } from './public-wait.js';
import { createStopWaits } from './stop-notices.js';
import { createWaitFile, parseJson, sessionIdSchema, type Wait } from './wait-file.js';
import { createWakeDelivery, isWakingWait } from './wake-delivery.js';
import { subjectOf } from './wake-message.js';
import type * as API from '../../../contracts/lib/extension-waits/runtime.js';
export { EXTENSION_WAIT_SOURCE } from './wake-message.js';
export type { ExtensionWaitsOptions, ExtensionWaitsSnapshot, PublicWaitSource, StartWaitInput, StopWaitInput } from '../../../contracts/lib/extension-waits/runtime.js';

type Store = Map<string, Wait>;
type Test = (row: Wait) => boolean;
type Clock = () => number;
type Undo = () => void;
type Runtime = ReturnType<typeof API.createExtensionWaitsRuntime>;
const scan = binding<{
  (rows: Store, mode: 'session', id: string): Wait[];
  (rows: Store, mode: 'due', active: Set<string>, check: Test, now: Clock): Wait[];
  (rows: Store, mode: 'next', active: Set<string>, check: Test): number | undefined;
}>('waits.scan');
const capacity = binding<(held: Map<string, number>, session: string, count?: number, total?: number) => string | undefined>('waits.capacity');
const expire = binding<(rows: Wait[], current: Test, reason: string) => void>('waits.expire');
const scheduleBatch = binding<(rows: Wait[], current: Test, now: Clock, delay: number, failure?: string) => void>('waits.batch');
const remove = binding<(store: Store, rows: Wait[], current: Test, pending: boolean) => { before: Wait[]; removed: Wait[] } | null>('waits.remove');
const restore = binding<(store: Store, rows: Wait[]) => void>('waits.restore');
const sessionID = z.string().min(1);
const events = z.discriminatedUnion('type', [
  z.object({ type: z.literal('session.deleted'), properties: z.object({ sessionID }) }),
  z.object({ type: z.literal('session.status'), properties: z.object({ sessionID, status: z.object({ type: z.string().min(1) }) }) }),
]);
const unavailable = 'the extension was paused or removed, or its approval to wake sessions was withdrawn';
const dropped = 'the extension no longer offers this wait';
const failing = 'every check of it failed for six hours';
const detail = <T>(error: T) => hasProperties(error) ? error.message ?? error : error;
const http = (status: number, text: string) => Object.assign(new Error(text), { status });
const ignore = () => undefined;
const retry = (count: number) => Math.min(60000, 2000 * 2 ** Math.max(0, count - 1));
function requireSession(raw: API.StartWaitInput['sessionID'], operation: string) {
  const session = sessionIdSchema.safeParse(raw).data;
  if (!session) throw http(400, `${operation} must be called from a session`);
  return session;
}
export const isWaitProvider: typeof API.isWaitProvider = (guest): guest is WaitProvider => {
  const granted = guest?.capabilityGrants;
  return !!guest && guest.enabled !== false && Array.isArray(guest.waits) && guest.waits.length > 0
    && Array.isArray(granted) && granted.includes('service') && granted.includes('wake')
    && isGuestApproved({ requested: requestedGuestCapabilities(guest), granted });
};

function storage(options: API.ExtensionWaitsOptions, now: Clock, warn: typeof console.warn) {
  const file = createWaitFile({ dataDir: options.dataDir, now, warn });
  const rows: Store = new Map();
  const restored = new WeakSet<Wait>();
  const waitsOf = (session: string) => scan(rows, 'session', session);
  let revision = 0;
  let loading: Promise<void> | null = null;
  let writing = Promise.resolve();
  function load() {
    loading ??= file.read().then(snapshot => {
      for (const row of snapshot.waits) if (!rows.has(row.id)) {
        restored.add(row);
        rows.set(row.id, row);
      }
      revision = Math.max(revision, snapshot.revision, now());
    }).catch(error => { loading = null; throw error; });
    return loading;
  }
  const write = () => file.write([...rows.values()], revision);
  function enqueue<T>(step: () => Promise<T>) {
    const result = writing.then(step);
    writing = result.then(ignore, error => { warn('[extension-waits] failed to persist waits:', detail(error)); });
    return result;
  }
  function publish(sessions: string[]) {
    for (const id of new Set(sessions)) options.broadcastUiEvent?.({
      type: 'openchamber:extension-waits.updated', properties: { revision, sessionID: id, waits: waitsOf(id).map(toPublicWait) },
    });
  }
  async function commit(sessions: string[]) {
    if (sessions.length) revision++;
    try { await enqueue(write); } finally { publish(sessions); }
  }
  const mutate = (apply: () => Undo | null, sessions: string[] = []) => enqueue(async () => {
    const undo = apply();
    if (!undo) return false;
    revision++;
    try { await write(); }
    catch (error) {
      undo();
      revision++;
      publish(sessions);
      throw error;
    }
    publish(sessions);
    return true;
  });
  const snapshot = () => ({ revision, waits: Array.from(rows.values(), toPublicWait) });
  return { rows, waitsOf, load, restored, commit, mutate, snapshot, flush: () => writing };
}

export const createExtensionWaitsRuntime: typeof API.createExtensionWaitsRuntime = options => {
  const { alarmSources, dataDir, persistPath, listGuests, proxyServiceRequest, getOpenCodeAuthHeaders, buildOpenCodeUrl,
    fetchImpl = fetch, now = Date.now, createId = () => randomUUID(), timers = { setTimeout, clearTimeout }, quietMs = 500,
    retryDelayMs = retry, warn = (...args) => console.warn(...args), insideSpace = false, onComplete = async () => undefined,
    readArchiveState = async () => 'active', routeWake = async () => false } = options;
  const { rows, waitsOf, load, restored, commit, mutate, snapshot, flush } = storage(options, now, warn);
  const controller = new AbortController();
  const hub = createHubSubscription();
  const held = new Map<string, number>();
  const deleted = new Set<string>();
  const active = new Set<string>();
  const blocked = new WeakSet<Wait>();
  const failures = new Map<string, number>();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const current = (row: Wait) => !stopped && rows.get(row.id) === row;
  const allowed = (row: Wait) => hub.isConnected() || (!isScript(row) && !blocked.has(row));
  const request = createOpenCodeRequest({ getOpenCodeAuthHeaders, buildOpenCodeUrl, fetchImpl, timeoutMs: 15000 });
  const built = createBuiltInWaits({
    alarmSources, request, timers, now, createId, warn, isCurrent: current, storedWaits: () => [...rows.values()],
    owner: createHash('sha256').update(dataDir).digest('hex').slice(0, 8),
    isSessionArchived: async id => await readArchiveState(id) === 'archived',
    dropWait: row => drop([row]).then(ignore), endWait: (row, reason) => expire([row], current, reason),
    failureLimitMs: 21600000, failingReason: failing,
  });
  const delivery = createWakeDelivery({
    maxFailures: 8, quietMs, now, timers, retryDelayMs, isStopped: () => stopped, isConnected: () => hub.isConnected(),
    isCurrent: current, waitsOf, readArchiveState, routeWake, mutate, drop: ending => drop(ending), warn,
    postSynthetic: (id, body) => request(`/api/session/${encodeURIComponent(id)}/synthetic`, { method: 'POST', body }).then(ignore),
  });
  async function drop(ending: Wait[], pending = false): Promise<Wait[]> {
    const id = ending[0]?.sessionID;
    if (!id) return [];
    let removed: Wait[] = [];
    try {
      const changed = await mutate(() => {
        const tx = remove(rows, ending, current, pending);
        if (!tx) return null;
        removed = tx.removed;
        return () => restore(rows, tx.before);
      }, [id]);
      if (!changed) return [];
    } catch (error) {
      schedule();
      delivery.armIfIdle(id);
      throw error;
    }
    delivery.onRemoved(removed, id);
    built.release(removed);
    schedule();
    return removed;
  }
  async function listProviders() {
    const guests = await listGuests();
    return new Map((Array.isArray(guests) ? guests : []).filter(isWaitProvider).map(guest => [guest.id, guest]));
  }
  async function catalog() {
    try { return await listProviders(); }
    catch (error) { throw http(503, `The extension catalog could not be read: ${detail(error)}`); }
  }
  async function ask<T>(guest: WaitProvider, path: string, body: T) {
    let response;
    try {
      response = await proxyServiceRequest({
        guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service: guest.service,
        granted: guest.capabilityGrants, persistPath, method: 'POST', path, body: JSON.stringify(body),
        timeoutMs: WAIT_REQUEST_TIMEOUT_MS, idleStopMs: 600000, signal: controller.signal, responseMax: 262144,
      });
    } catch (error) {
      const offline = hasProperties(error) && isString(error.code) && ['NO_SERVICE', 'DISABLED', 'CANCELLED'].includes(error.code);
      throw Object.assign(http(offline ? 503 : 502, `The extension's service could not be reached: ${detail(error)}`), { unavailable: offline });
    }
    if (response.status !== 200) throw http(502, `The extension's service answered HTTP ${response.status}`);
    return parseJson(response.body);
  }
  const stopWaits = createStopWaits({ waitsOf, load, drop: (...ending) => drop(ending), toPublicWait, listProviders,
    ask, createId, warn, requireSession });
  function schedule() {
    if (timer) timers.clearTimeout(timer);
    timer = null;
    if (stopped) return;
    const next = scan(rows, 'next', active, allowed);
    if (next === undefined || !Number.isFinite(next)) return;
    timer = timers.setTimeout(() => {
      timer = null;
      return runChecks().catch(error => warn('[extension-waits] checks failed:', detail(error)));
    }, Math.max(0, next - now()));
    timer.unref?.();
  }
  async function completed(row: Wait) {
    try { if (!(await drop([row], true)).length) return; }
    catch (error) {
      warn(`[extension-waits] ${row.id} completed but could not be removed; trying again: ${detail(error)}`);
      return;
    }
    void onComplete(row.sessionID).catch(error =>
      warn(`[extension-waits] could not notify the owner of completed wait ${row.id}:`, detail(error)));
  }
  async function checkType(guest: WaitProvider, type: WaitContribution, due: Wait[]) {
    const key = `${guest.id}/${type.id}`;
    const interval = resolveWaitInterval(type);
    for (let offset = 0; offset < due.length; offset += WAITS_CHECK_BATCH_MAX) {
      const batch = due.slice(offset, offset + WAITS_CHECK_BATCH_MAX).filter(current);
      if (!batch.length) continue;
      let data;
      try {
        const waits = batch.map(({ id, type, args, state }) => ({ id, type, args, state: state ?? null }));
        data = waitCheckResultSchema.safeParse(await ask(guest, WAITS_CHECK_PATH, { v: WAITS_WIRE_VERSION, requestId: createId(), waits })).data;
        if (!data) throw http(502, "The extension's service answered a check with an unexpected body");
      } catch (error) {
        const count = (failures.get(key) ?? 0) + 1;
        failures.set(key, count);
        if (count === 1) warn(`[extension-waits] ${key}: a check failed (${detail(error)}); trying again later`);
        scheduleBatch(batch, current, now, Math.min(600000, interval * 2 ** count), failing);
        continue;
      }
      failures.delete(key);
      for (const row of batch) row.failingSince = null;
      await applyCheckResults(batch, data.results, { isCurrent: current, removeCompleted: completed,
        endUnreadable: row => expire([row], current, 'the extension answered its check with something OpenChamber could not read') });
      scheduleBatch(batch, current, now, interval);
    }
  }
  function classify(due: Wait[], providers: Map<string, WaitProvider>, checking: boolean) {
    const result = groupExtensionChecks(due, providers, sourceOf, (row, guest) => {
      if (!checking || hub.isConnected() || !restored.has(row) || !guest.service?.provides?.includes('opencode')) return false;
      blocked.add(row);
      return true;
    });
    expire(result.unavailable, current, unavailable);
    expire(result.dropped, current, dropped);
    return result;
  }
  async function checkExtensions(due: Wait[]) {
    if (!due.length) return;
    let providers;
    try { providers = await listProviders(); }
    catch (error) {
      warn('[extension-waits] the extension catalog could not be read:', detail(error));
      for (const row of due) row.nextCheckAt = now() + 60000;
      return;
    }
    const { groups } = classify(due, providers, true);
    await Promise.all(Array.from(groups.values(), group => checkType(group.guest, group.type, group.waits)));
  }
  async function runChecks() {
    if (stopped) return;
    await load();
    const due = scan(rows, 'due', active, allowed, now);
    const labels = new Map(due.map(row => [row.id, row.label]));
    for (const row of due) active.add(row.id);
    built.markTimers(due);
    const rung = new Set(due.filter(isWakingWait).map(row => row.sessionID));
    const other = due.filter(row => !row.wake);
    if (rung.size) {
      await commit([...rung]).catch(ignore);
      for (const id of rung) delivery.arm(id, 0);
    }
    try {
      if (other.length) await Promise.all([checkExtensions(other.filter(row => !isBuiltIn(row))), built.checkPending(other)]);
    } finally { for (const row of due) active.delete(row.id); }
    if (stopped) return;
    if (other.length) {
      const changed = other.filter(row => current(row) && (row.wake || row.label !== labels.get(row.id)));
      await commit(changed.map(row => row.sessionID)).catch(ignore);
      for (const row of other) if (current(row) && row.wake) delivery.armIfIdle(row.sessionID, 0);
    }
    schedule();
  }
  async function guestWait(name: string, session: string, input: API.StartWaitInput): Promise<() => Promise<PreparedWait>> {
    const match = /^([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)$/.exec(name);
    if (!match) throw http(400, 'source must be "alarm", "timer", "script", or "<extension>/<wait>" as wait.list names it');
    await load();
    const guest = (await catalog()).get(match[1] ?? '');
    const type = guest?.waits.find(item => item.id === match[2]);
    if (!guest || !type) throw http(404, `No extension offers the wait "${input.source}" here; wait.list names the ones this session can start`);
    const raw = isString(input.args) ? parseJson(input.args) ?? input.args : input.args;
    const parsed = waitArgsSchema(type.params).safeParse(raw ?? {});
    if (!parsed.success) throw http(400, parsed.error.issues[0]?.message ?? "args do not match the wait's params");
    const args = parsed.data;
    const directory = input.directory || null;
    return async () => {
      const id = `wait_${createId()}`;
      const response = waitStartResultSchema.safeParse(await ask(guest, WAITS_START_PATH, {
        v: WAITS_WIRE_VERSION, requestId: createId(), wait: { id, type: type.id, args, session: { id: session, directory } },
      }));
      if (!response.success) {
        const issue = response.error.issues[0];
        const field = issue?.path.length ? ` (${issue.path.join('.')}: ${issue.message})` : '';
        throw http(502, `The extension's service answered the wait with an unexpected body${field}`);
      }
      if (!response.data.ok) throw http(400, `The extension refused the wait: ${response.data.error}`);
      const record: Wait = {
        id, sessionID: session, directory, guestId: guest.id, extensionName: guest.name || null, type: type.id,
        title: type.title, label: response.data.label ?? null, args, state: response.data.state ?? null,
        startedAt: now(), nextCheckAt: now() + resolveWaitInterval(type), failingSince: null, wake: null,
      };
      return { record, next: `A message arrives in this session when ${subjectOf(record)} fires: ${type.description}. One wake ends the wait. End your turn now if you have nothing else to do; never wait with a sleep loop.` };
    };
  }
  const startWait: Runtime['startWait'] = async input => {
    if (insideSpace) throw http(400, 'Waits are not available inside an isolated space');
    const id = requireSession(input.sessionID, 'wait.start');
    const name = isString(input.source) ? input.source.trim() : '';
    const builtin = built.prepare(name, { sessionID: id, directory: input.directory, rawArgs: input.args });
    const prepare: () => Promise<PreparedWait> = builtin ?? await guestWait(name, id, input);
    if (builtin) await load();
    const error = capacity(held, id, waitsOf(id).length, rows.size);
    if (error) throw http(409, error);
    let reserved = true;
    const release = () => {
      if (reserved) capacity(held, id);
      reserved = false;
    };
    try {
      const { record, next, discard } = await prepare();
      try {
        if (builtin && deleted.has(id)) throw http(404, 'The session was deleted while the wait was starting');
        await mutate(() => {
          release();
          rows.set(record.id, record);
          return () => rows.delete(record.id);
        }, [id]).catch(error => {
          throw http(500, `OpenChamber could not save the wait, so it is not waiting: ${detail(error)}`);
        });
        schedule();
        return { waiting: toPublicWait(record), next };
      } catch (error) {
        await discard?.().catch(ignore);
        throw error;
      }
    } finally { release(); }
  };
  const processPayload: Runtime['processPayload'] = payload => {
    if (stopped) return;
    const event = events.safeParse(payload).data;
    if (!event) return;
    const id = event.properties.sessionID;
    if (event.type === 'session.deleted') {
      deleted.add(id);
      if (deleted.size > 200) deleted.delete(deleted.values().next().value ?? '');
      void drop(waitsOf(id)).catch(ignore);
    } else if (event.properties.status.type === 'idle') delivery.arm(id);
  };
  function sync(reconnected: boolean) {
    if (stopped) return;
    if (hub.isConnected()) {
      if (reconnected) built.onConnected();
      else void built.collectOrphans();
    }
    schedule();
    if (!hub.isConnected() || stopped) return;
    const waking = [...rows.values()].filter(isWakingWait).map(row => row.sessionID);
    for (const id of new Set(waking)) delivery.arm(id, reconnected ? 0 : quietMs);
  }
  return {
    load, snapshot, stopWaits, startWait, runChecks, processPayload, collectOrphans: built.collectOrphans,
    flush: () => flush().then(() => stopWaits.flush()),
    async listWaits(raw) {
      const id = requireSession(raw, 'wait.list');
      await load();
      const providers = await catalog();
      const sources: API.PublicWaitSource[] = insideSpace ? [] : await built.sources();
      for (const guest of providers.values()) for (const type of guest.waits) sources.push({
        source: `${guest.id}/${type.id}`, extension: guest.name || guest.id, title: type.title,
        description: type.description, params: { ...type.params },
      });
      return { sources, waiting: waitsOf(id).map(toPublicWait) };
    },
    async reconcile() {
      if (stopped) return;
      await load();
      const providers = await listProviders().catch(ignore);
      if (!providers) return;
      const pending = [...rows.values()].filter(row => !row.wake && !isBuiltIn(row));
      const result = classify(pending, providers, false);
      const sessions = [...result.unavailable, ...result.dropped].map(row => row.sessionID);
      if (!sessions.length) return;
      await commit(sessions).catch(ignore);
      for (const id of sessions) delivery.arm(id, 0);
      schedule();
    },
    start(events) {
      const detach = hub.attach(events, { onPayload: processPayload, onConnect() {
        delivery.resetFailures();
        void load().then(() => sync(true)).catch(ignore);
      } });
      void load().then(() => sync(false)).catch(error => warn('[extension-waits] failed to load waits:', detail(error)));
      return detach;
    },
    stop() {
      stopped = true;
      hub.stop();
      controller.abort();
      built.stop();
      if (timer) timers.clearTimeout(timer);
      timer = null;
      delivery.stop();
    },
  };
};
