import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/runtime.js';
import { createHubSubscription } from '../event-stream/hub-subscription.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { createOpenCodeRequest } from '../opencode/session-request.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { isTrackedItemInput, parseTrackedItem, threadInstance, trackedItemKey } from '../tracked-items/items.js';
import { armQueueRemoval, cleanQueueRemovalReason, latestQueueRemovalSchema, observeQueueRemoval, queueRemovalStateSchema } from './queue-removal.js';
import { createReadClock } from './unreadable.js';
import { buildWakeMessage, EVENTS, type PrWatchEvent } from './wake-message.js';
import { cleanupMayArchive, CLEANUP_GRACE_MS } from './worktree.js';
import type * as API from '../../../contracts/lib/pr-watch/runtime.js';
export { PR_WATCH_SOURCE, type PrWatchEvent } from './wake-message.js';
export type {
  PrWatchSnapshot, PrWatchEventHub, PrWatchInput, TrackedWatchState, PrWatchTrackedItems, PrWatchOptions,
  PublicPrWatch, PublicPrWatchSnapshot, PublicPrWait, PrWatchStartResult, PrWatchStopResult,
} from '../../../contracts/lib/pr-watch/runtime.js';

type Runtime = ReturnType<typeof API.createPrWatchRuntime>;
type Service = Parameters<Runtime['attach']>[0];
type Thread = NonNullable<ReturnType<typeof API.parsePullRequestUrl>>;
const session = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/);
const nonempty = z.string().min(1);
const time = z.number().nonnegative();
const state = z.enum(['open', 'closed', 'merged']);
const checks = z.enum(['success', 'failure', 'pending', 'unknown']);
const activity = z.number().int().nonnegative();
const snapshotSchema = z.object({
  state, headSha: z.string().nullable(), checks: checks.nullable(), merge: z.string().nullable(),
  activity: activity.nullable(), title: z.string(),
});
const pullSchema = z.object({
  state, title: z.string().optional(), headSha: z.string().optional(), head: z.string().optional(),
  headRepository: z.string().optional(), mergeableState: z.string().nullish(),
  checks: z.object({ state: checks }).nullish(), activity: activity.optional(), latestQueueRemoval: latestQueueRemovalSchema,
});
const details = z.object({
  failedChecks: z.array(z.string()).catch([]), recentActivity: z.array(z.object({ author: z.string() })).catch([]),
});
const saved = z.object({
  sessionID: session, directory: nonempty, url: nonempty, item: z.unknown(), startedAt: time,
  baselineAt: time.catch(0), last: snapshotSchema.nullable(), queueRemoval: queueRemovalStateSchema,
  wake: z.object({
    events: z.array(z.enum(EVENTS)).min(1), messageID: z.string().nullable(), failedChecks: z.array(z.string()).catch([]),
    authors: z.array(z.string()).catch([]), queueRemovalReason: z.string().optional().transform(cleanQueueRemovalReason).catch(undefined),
    notBefore: time.optional().catch(undefined),
  }).nullable(),
});
const fileSchema = z.object({ revision: activity.optional(), watches: z.array(z.unknown()) });
const incoming = z.discriminatedUnion('type', [
  z.object({ type: z.literal('session.deleted'), properties: z.object({ sessionID: nonempty }) }),
  z.object({ type: z.literal('session.status'), properties: z.object({ sessionID: nonempty, status: z.object({ type: nonempty }) }) }),
]);
type Watch = Omit<z.output<typeof saved>, 'item'> & { item: Thread };
type Pull = z.output<typeof pullSchema>;
type Update = { events: PrWatchEvent[]; count: number; reason?: string; degraded?: boolean };
type Removal = z.output<typeof latestQueueRemovalSchema>;
const parse = binding<(value: API.PrWatchInput['url'], read: typeof parseTrackedItem) => Thread | null>('pr.parse');
export const parsePullRequestUrl: typeof API.parsePullRequestUrl = value => parse(value, parseTrackedItem);
export const changesBetween: typeof API.changesBetween = binding<typeof API.changesBetween>('pr.changes');
const view = binding<(record: Watch) => API.PublicPrWatch>('pr.public');
const wait = binding<(record: Watch) => API.PublicPrWait>('pr.wait');
const update = binding<(record: Watch, next: API.PrWatchSnapshot, event: Removal, observe: typeof observeQueueRemoval) =>
  Update | null>('pr.update');
const install = binding<(records: Map<string, Watch>, id: string, record: Watch, event: Removal, arm: typeof armQueueRemoval) =>
  void>('pr.install');
const snapshotOf = (pull: Pull): API.PrWatchSnapshot => ({
  state: pull.state, headSha: pull.headSha ?? null, checks: pull.checks?.state ?? null, merge: pull.mergeableState ?? null,
  activity: pull.activity ?? null, title: pull.title ?? '',
});
const key = (watch: Watch) => `${watch.sessionID} ${trackedItemKey(watch.item)}`;
const problem = (status: number, message: string) => Object.assign(new Error(message), { status });
const invalidAddress = () => problem(400, 'url must be the address of a GitHub pull request or a GitLab merge request');
const params = { url: { type: 'string', description: 'Address of a GitHub pull request or GitLab merge request', required: true } };
const description = 'Wakes the session when a check fails or every check passes, someone comments or reviews, the branch conflicts or falls behind, GitHub removes it from the merge queue, or it is merged or closed, and ends with a message when the pull request could not be read for 30 minutes. Each pull request is its own wait; starting one again starts it over';
const next = 'A message arrives in this session when a check fails, every check passes, someone comments or reviews, the branch conflicts or falls behind, GitHub removes it from the merge queue, or the pull request is merged or closed. One also arrives, ending the wait, when OpenChamber could not read the pull request for 30 minutes.';

export const createPrWatchRuntime: typeof API.createPrWatchRuntime = ({
  dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl = fetch, broadcastUiEvent, insideSpace,
  readSettings = async () => null, readArchiveState = async () => 'active', routeWake = async () => false,
  now = Date.now, quietMs = 500, cleanupGraceMs = CLEANUP_GRACE_MS,
  retryDelayMs = count => Math.min(60_000, 2000 * 2 ** (count - 1)),
}) => {
  const file = join(dataDir, 'pr-watch.json');
  const request = createOpenCodeRequest({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, timeoutMs: 15000 });
  const records = new Map<string, Watch>();
  const hub = createHubSubscription();
  const clock = createReadClock<Watch>(now);
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const failures = new Map<string, number>();
  const sending = new Set<string>();
  const queued = new Set<string>();
  const enriching = new WeakSet<Watch>();
  const rotated = new WeakSet<Watch>();
  const reads = new WeakMap<Watch, number>();
  let service: Service | undefined;
  let release: (() => void) | undefined;
  let loading: Promise<void> | undefined;
  let writes = Promise.resolve();
  let revision = 0;
  let stopped = false;
  const current = (row: Watch) => !stopped && records.get(key(row)) === row;
  const rows = (id: string) => Array.from(records.values()).filter(row => row.sessionID === id);
  const pending = (id: string) => rows(id).filter(row => row.wake);
  async function restore() {
    let text;
    try { text = await readFile(file, 'utf8'); }
    catch (error) {
      if (controlErrorFields(error)?.code !== 'ENOENT') throw error;
      revision = Math.max(revision, now());
      return;
    }
    let data;
    try { data = fileSchema.parse(JSON.parse(text)); }
    catch {
      const backup = `${file}.corrupt-${now()}`;
      await rename(file, backup).catch(() => undefined);
      console.warn(`[pr-watch] file was unreadable and moved to ${backup}`);
    }
    for (const raw of data?.watches ?? []) {
      const row = saved.safeParse(raw).data;
      if (!row || !isTrackedItemInput(row.item)) continue;
      const item = parseTrackedItem(row.item);
      if (item?.kind !== 'pull') continue;
      const record = { ...row, item };
      if (records.has(key(record))) continue;
      records.set(key(record), record);
      clock.markRead(record);
    }
    revision = Math.max(revision, data?.revision ?? 0, now());
  }
  const load = () => loading ??= restore().catch(error => { loading = undefined; throw error; });
  function persist() {
    const data = JSON.stringify({ version: 1, revision, watches: [...records.values()] });
    const operation = writes.then(async () => {
      await mkdir(dataDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, data, { mode: 0o600 });
      await rename(temp, file);
    });
    writes = operation.catch(error => console.warn('[pr-watch] failed to persist watches:', error?.message ?? error));
    return operation;
  }
  function interest() {
    const items = new Map<string, Thread>();
    for (const row of records.values()) if (!row.wake) items.set(trackedItemKey(row.item), row.item);
    service?.trackedItems.setServerInterest('pr-watch', items, { queueRemovals: true });
  }
  function commit(sessionID: string) {
    revision++;
    const watches = rows(sessionID).map(view);
    broadcastUiEvent?.({ type: 'openchamber:pr-watch.updated', properties: { revision, sessionID, watches, watch: watches.at(-1) ?? null } });
    return persist();
  }
  function clear(id: string) {
    clearTimeout(timers.get(id));
    timers.delete(id);
  }
  function schedule(id: string, delay = quietMs) {
    const list = pending(id);
    if (stopped || !hub.isConnected() || !list.length) return;
    const due = Math.min(...list.map(row => row.wake?.notBefore ?? 0));
    clear(id);
    const timer = setTimeout(() => {
      timers.delete(id);
      void deliver(id).catch(error => console.warn('[pr-watch] wake failed:', error?.message ?? error));
    }, Math.max(0, delay, due - now()));
    timer.unref?.();
    timers.set(id, timer);
  }
  function scheduleAll(delay = quietMs) {
    for (const id of new Set([...records.values()].filter(row => row.wake).map(row => row.sessionID))) schedule(id, delay);
  }
  async function drop(list: Watch[]) {
    const active = list.filter(current);
    const id = active[0]?.sessionID;
    if (!id) return;
    for (const row of active) {
      records.delete(key(row));
      failures.delete(key(row));
    }
    if (!pending(id).length) clear(id);
    else if (!timers.has(id)) schedule(id);
    interest();
    await commit(id);
  }
  function retry(row: Watch, reason: string) {
    if (!current(row) || !hub.isConnected()) return;
    const count = (failures.get(key(row)) ?? 0) + 1;
    failures.set(key(row), count);
    if (count < 8) return schedule(row.sessionID, retryDelayMs(count));
    console.warn(`[pr-watch] giving up waking ${row.sessionID}: ${reason}`);
    return drop([row]);
  }
  async function saveId(row: Watch, expected: string | null) {
    if (!current(row) || row.wake?.messageID !== expected) return null;
    const id = createMessageId(now());
    row.wake.messageID = id;
    try { await persist(); }
    catch (error) {
      if (row.wake.messageID === id) row.wake.messageID = expected;
      throw error;
    }
    return current(row) && row.wake.messageID === id ? id : null;
  }
  async function send(row: Watch) {
    const { sessionID, wake } = row;
    const state = await readArchiveState(sessionID).catch(() => 'unknown');
    if (!current(row) || !wake) return;
    if (state === 'archived') return drop(rows(sessionID));
    if (state !== 'active') return retry(row, 'could not read whether the session is archived');
    const message = buildWakeMessage({ url: row.url, wake }, row.item.number);
    try {
      if (await routeWake(sessionID, message, `${key(row)}@${row.startedAt}`)) return drop([row]);
    } catch (error) { return retry(row, String(controlErrorFields(error)?.message ?? error)); }
    const id = wake.messageID ?? await saveId(row, null);
    if (!id) return;
    try {
      const result = await sendSyntheticWithConflictRecovery(id, {
        now, isCurrent: () => current(row),
        async send(id) {
          await request(`/api/session/${encodeURIComponent(sessionID)}/synthetic`, {
            method: 'POST', body: { id, ...message, delivery: 'steer', resume: true },
          });
        },
        rotateId: rotated.has(row) ? undefined : async old => {
          const replacement = await saveId(row, old);
          if (replacement) rotated.add(row);
          return replacement;
        },
        onConflict: event => console.warn(formatSyntheticConflictWarning('pr-watch', { sessionID, entityId: trackedItemKey(row.item) }, event)),
      });
      if (result === 'aborted') return;
    } catch (error) {
      const fields = controlErrorFields(error);
      if (fields?.status !== 404) return retry(row, String(fields?.message ?? error));
    }
    return drop([row]);
  }
  async function deliver(id: string) {
    if (stopped || !hub.isConnected()) return;
    if (sending.has(id)) { queued.add(id); return; }
    const available = pending(id).filter(row => !enriching.has(row));
    const record = available.find(row => (row.wake?.notBefore ?? 0) <= now());
    if (!record) {
      if (available.length) schedule(id);
      return;
    }
    sending.add(id);
    try { await send(record); }
    finally {
      sending.delete(id);
      if (queued.delete(id)) schedule(id);
    }
  }
  async function read(item: Thread, full: boolean) {
    const { owner, repo, number, provider } = item;
    const result = await service?.readers.sourceControl({
      provider, instance: threadInstance(item), accountId: null, issues: [],
      pulls: [full ? { owner, repo, number } : { owner, repo, number, queueRemoval: true }],
      ...(full && { details: true }),
    });
    if (result?.status === 'disconnected' && !full) {
      const label = provider === 'gitlab' ? 'GitLab' : 'GitHub';
      throw problem(400, `OpenChamber has no ${label} account connected for ${threadInstance(item)}, so it cannot follow this pull request`);
    }
    if (result?.status !== 'ok') return null;
    const summary = result.pulls?.find(pull => pull?.number === number);
    if (!summary && !full) throw problem(404, 'The pull request could not be read: it does not exist, or the connected account cannot see it');
    return summary;
  }
  async function enrich(row: Watch, count: number) {
    const data = details.safeParse(await read(row.item, true).catch(() => null)).data;
    if (!data || !current(row) || !row.wake || row.wake.messageID) return;
    if (row.wake.events.includes('checks-failed')) row.wake.failedChecks = data.failedChecks;
    if (row.wake.events.includes('activity')) row.wake.authors = data.recentActivity.slice(0, Math.max(1, count)).map(entry => entry.author);
    await persist().catch(() => undefined);
  }
  async function apply(row: Watch, pull: Pull, at: number) {
    if (row.wake || !current(row) || at < (reads.get(row) ?? row.baselineAt)) return;
    reads.set(row, at);
    const change = update(row, snapshotOf(pull), pull.latestQueueRemoval, observeQueueRemoval);
    if (!change) return;
    if (change.degraded) console.warn(`[pr-watch] pull request #${row.item.number}: a merge queue removal stamped within a second of the watch start, with no timeline read before it, is taken as history and does not wake the session`);
    const { events, reason, count } = change;
    if (!events.length) return commit(row.sessionID);
    let notBefore;
    if (events.includes('merged')) {
      const archive = await cleanupMayArchive({
        readSettings, readProviderRemote: service?.readProviderRemote, directory: row.directory, provider: row.item.provider,
        instance: threadInstance(row.item), head: pull.head && pull.headRepository ? { branch: pull.head, repository: pull.headRepository } : undefined,
      });
      if (!current(row)) return;
      if (archive) notBefore = now() + cleanupGraceMs;
    }
    row.wake = { events, messageID: null, failedChecks: [], authors: [], queueRemovalReason: reason, notBefore };
    const full = events.includes('checks-failed') || events.includes('activity');
    if (full) enriching.add(row);
    try {
      interest();
      await commit(row.sessionID);
      if (full) await enrich(row, count);
    } finally { enriching.delete(row); }
    schedule(row.sessionID, 0);
  }
  async function changed(states: API.TrackedWatchState[]) {
    for (const entry of states) {
      const pull = pullSchema.safeParse(entry.state).data;
      if (!pull) continue;
      for (const row of [...records.values()]) {
        if (trackedItemKey(row.item) !== entry.key) continue;
        clock.markRead(row);
        await apply(row, pull, entry.requestedAt ?? 0);
      }
    }
  }
  async function expire() {
    for (const row of [...records.values()]) {
      if (!current(row) || row.wake || !clock.isUnreadable(row)) continue;
      console.warn(`[pr-watch] pull request #${row.item.number} could not be read for 30 minutes; telling the session and ending its wait`);
      row.wake = { events: ['unreadable'], messageID: null, failedChecks: [], authors: [], queueRemovalReason: undefined };
      interest();
      await commit(row.sessionID);
      schedule(row.sessionID, 0);
    }
  }
  const watch: Runtime['watch'] = async input => {
    if (insideSpace) throw problem(400, 'Watching a pull request is not available inside an isolated space');
    const sessionID = session.safeParse(input.sessionID).data;
    if (!sessionID) throw problem(400, 'pr.watch must be called from a session');
    if (!input.directory) throw problem(400, "The session's directory is unknown");
    const item = parsePullRequestUrl(input.url);
    if (!item) throw invalidAddress();
    if (!service?.trackedItems || !service.readers) throw problem(503, 'Pull request status is not available on this server yet');
    await load();
    const baselineAt = now();
    const pull = pullSchema.safeParse(await read(item, false).catch(error => {
      if (Number.isInteger(error?.status)) throw error;
      return null;
    })).data;
    if (pull && pull.state !== 'open') throw problem(409, `The pull request is already ${pull.state}: there is nothing to wait for`);
    const record = {
      sessionID, directory: input.directory, url: String(input.url).trim(), item, startedAt: now(), baselineAt,
      last: pull ? snapshotOf(pull) : null, wake: null,
    };
    install(records, key(record), record, pull?.latestQueueRemoval, armQueueRemoval);
    failures.delete(key(record));
    if (!pending(sessionID).length) clear(sessionID);
    interest();
    await commit(sessionID);
    return { watching: view(record), next };
  };
  const processPayload: Runtime['processPayload'] = payload => {
    if (stopped) return;
    const event = incoming.safeParse(payload).data;
    if (!event) return;
    const id = event.properties.sessionID;
    if (event.type === 'session.deleted') void drop(rows(id)).catch(() => undefined);
    else if (event.properties.status.type === 'idle') schedule(id);
  };
  return {
    watch, load, processPayload, snapshot: () => ({ revision, watches: Array.from(records.values(), view) }),
    async unwatch(raw, url) {
      const id = session.safeParse(raw).data;
      if (!id) throw problem(400, 'sessionID is invalid');
      const item = url === undefined ? null : parsePullRequestUrl(url);
      if (url !== undefined && !item) throw invalidAddress();
      await load();
      const ending = rows(id).filter(row => !item || trackedItemKey(row.item) === trackedItemKey(item));
      await drop(ending);
      return { watching: rows(id).map(view), stopped: !!ending.length };
    },
    waitSource: () => insideSpace ? null : { source: 'pr', extension: 'OpenChamber', title: 'Pull request', description, params: { ...params } },
    async listWaits(id) { await load(); return rows(id).map(wait); },
    attach(options) {
      service = { ...options };
      release?.();
      release = options.trackedItems.subscribe(states => {
        void changed(states).catch(error => console.warn('[pr-watch] could not apply a change:', error?.message ?? error));
      });
      void load().then(interest).catch(() => undefined);
    },
    start(target) {
      const detach = hub.attach(target, { onPayload: processPayload, onConnect() { failures.clear(); scheduleAll(0); } });
      void load().then(() => { interest(); scheduleAll(); })
        .catch(error => console.warn('[pr-watch] failed to load watches:', error?.message ?? error));
      clock.start(expire);
      return detach;
    },
    stop() {
      stopped = true;
      clock.stop();
      hub.stop();
      release?.();
      for (const id of timers.keys()) clear(id);
    },
    flush: () => writes,
  };
};
