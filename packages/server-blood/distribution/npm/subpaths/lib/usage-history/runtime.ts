import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { OpenCode, type SessionInfo, type SessionStatsInfo } from '@opencode/client';
import { binding } from '../../native.js';
import { writeFileAtomic } from '../opencode/atomic-write.js';
import { isProcessAlive } from '../shared/process-alive.js';
import { DateTime } from '../shared/luxon.js';
import { historyFileSchema, emptyHistory, emptyProjectDay, readHistoryRange, type HistoryFile } from './history.js';
import { dayBounds, dayKey, dayStart, isSessionNotFound, readSessionUsage, resolveOwners, transferSession } from './move.js';
import type { createUsageHistoryRuntime as Create } from '../../../contracts/lib/usage-history/runtime.js';
import type { SessionMove } from '../../../contracts/lib/usage-history/move.js';

type Span = { from?: number; to: number; backfill: boolean };
type Project = { id: string; canonical: string; name?: string | null };
type Frame = {
  now: () => number; slow: Map<string, { until: number; message: string }>; slowMoves: Map<string, number>; interval: number;
  equal: typeof isDeepStrictEqual; empty: typeof emptyProjectDay;
  date: (time: number) => string; start: (time: number) => number; week: (time: number) => number; bounds: (key: string) => ReturnType<typeof dayBounds>;
  data: HistoryFile; started: number; dirty: boolean; failure: string | null; timedOut: boolean;
  unread: Set<string>; listed: Map<string, SessionInfo[]>; blocked: Set<string>;
};
type HubPayload = import("../../../contracts/lib/event-stream/global-hub.js").GlobalStreamEvent["payload"] | import("../../../contracts/lib/event-stream/global-hub.js").GlobalStreamStatus;
type Events = { due: boolean; missed: boolean; changes: Set<string>; generation: number };
const observe = binding<(events: Events, event: HubPayload, status: boolean) => boolean>('usage.event');
const discover = binding<(frame: Frame, project: Project) => boolean>('usage.discover');
const ownership = binding<(frame: Frame, owners: Awaited<ReturnType<typeof resolveOwners>>) => void>('usage.ownership');
const ready = binding<(frame: Frame, id: string, moving: boolean) => SessionInfo[] | undefined>('usage.ready');
const moveReady = binding<(frame: Frame, item: SessionMove) => boolean>('usage.moveReady');
const failed = binding<(frame: Frame, target: Project | SessionMove, kind: 'list' | 'stats' | 'gone' | 'move', timedOut: boolean, cursor?: number | null) => void>('usage.failed');
const windowFor = binding<(frame: Frame, id: string, sessions: SessionInfo[]) => Span>('usage.window');
const schedule = binding<(frame: Frame, span: Span, stats: SessionStatsInfo) => {date: string; from: number; to: number}[]>('usage.schedule');
const answer = binding<(frame: Frame, span: Span, date: string, stats: SessionStatsInfo) => void>('usage.answer');
const apply = binding<(frame: Frame, span: Span, id: string, changed: boolean, cursor: number | null) => boolean>('usage.apply');
const message = <Cause>(error: Cause) => error instanceof Error ? error.message : String(error);
class Deadline extends Error {}

function files(dir: string, zone: () => string, now: () => number) {
  const file = path.join(dir, 'usage-history.json');
  const lock = path.join(dir, 'usage-history.lock');
  const claim = `${lock}.${process.pid}`;
  const holder = () => Number(fs.readFileSync(lock, 'utf8'));
  let cache: { data: HistoryFile; mtime: number | null; normalized: boolean } | undefined;
  const modified = () => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? null;
  return {
    invalidate() { cache = undefined; },
    acquire() {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(claim, String(process.pid));
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          try { fs.linkSync(claim, lock); return true; }
          catch (error) {
            if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
            const pid = holder();
            if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && isProcessAlive(pid)) return false;
            fs.rmSync(lock, { force: true });
          }
        }
        return false;
      } finally { fs.rmSync(claim, { force: true }); }
    },
    release() {
      try { if (holder() === process.pid) fs.rmSync(lock, { force: true }); }
      catch { return; }
    },
    load(writable: boolean) {
      const mtime = modified();
      if (cache && cache.mtime === mtime) return cache;
      if (mtime !== null) {
        const raw = fs.readFileSync(file, 'utf8');
        try {
          const parsed: unknown = JSON.parse(raw);
          const data = historyFileSchema.parse(parsed);
          return cache = { data, mtime, normalized: !isDeepStrictEqual(parsed, data) };
        } catch {
          if (!writable) return { data: emptyHistory(zone()), mtime: null, normalized: false };
          fs.renameSync(file, `${file}.unreadable-${now()}`);
        }
      }
      return cache = { data: emptyHistory(zone()), mtime: null, normalized: false };
    },
    save(data: HistoryFile) {
      fs.mkdirSync(dir, { recursive: true });
      writeFileAtomic(file, JSON.stringify(historyFileSchema.parse(data)));
      cache = { data, mtime: modified(), normalized: false };
    },
  };
}

export const createUsageHistoryRuntime: typeof Create = ({
  dataDir, now = Date.now, timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  chatRoots = [], storageIdOf, globalEventHub: hub, buildOpenCodeUrl, getOpenCodeAuthHeaders,
  syncIntervalMs = 3600000, startDelayMs = 60000, eventSyncDelayMs = 3000, statsTimeoutMs = 240000,
}) => {
  const storage = files(dataDir, timeZone, now);
  const events: Events = { due: true, missed: false, changes: new Set(), generation: 0 };
  const retries = new Set<string>();
  const slow = new Map<string, { until: number; message: string }>();
  const slowMoves = new Map<string, number>();
  const discovery = Math.min(30000, statsTimeoutMs);
  let syncedAt: number | null = null;
  let error: string | null = null;
  let stopped = false;
  let running: { full: boolean; promise: Promise<void> } | undefined;
  let queued: Promise<void> | undefined;
  let controller: AbortController | undefined;
  let pending: NodeJS.Timeout | undefined;
  let again = false;
  const dispose: (() => void)[] = [];
  const status = () => ({ syncedAt, syncing: !!running, error });

  async function run(full: boolean) {
    if (!storage.acquire()) {
      storage.invalidate();
      events.changes.clear();
      retries.clear();
      return;
    }
    const changes = [...events.changes];
    const retry = [...retries];
    events.changes.clear();
    retries.clear();
    if (full) events.due = false;
    const { signal } = controller = new AbortController();
    const started = now();
    let saved = false;
    let attempted: string[] | undefined;
    const unread = new Set<string>();
    async function request<T>(send: (signal: AbortSignal) => Promise<T>, timeout = statsTimeoutMs) {
      const deadline = AbortSignal.timeout(timeout);
      try { return await send(AbortSignal.any([signal, deadline])); }
      catch (cause) { if (deadline.aborted) throw new Deadline(message(cause)); throw cause; }
    }
    try {
      const { data, normalized } = storage.load(true);
      const zone = data.timeZone;
      const client = OpenCode.make({ baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers: { ...getOpenCodeAuthHeaders() } });
      const projects = await client.project.list({ archived: true }, { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
      const generation = events.generation;
      const listed = new Map<string, SessionInfo[]>();
      const frame: Frame = {
        data, started, dirty: normalized, now, unread, listed, slow, slowMoves, interval: syncIntervalMs,
        timedOut: false, failure: null, blocked: new Set<string>(),
        equal: isDeepStrictEqual, empty: emptyProjectDay,
        date: (time: number) => dayKey(time, zone), start: (time: number) => dayStart(time, zone),
        week: (time: number) => DateTime.fromMillis(time, { zone }).plus({ days: 7 }).toMillis(),
        bounds: (key: string) => dayBounds(key, zone),
      };
      let persisted = Date.now();
      function save(force = true) {
        if (!frame.dirty || (!force && Date.now() - persisted < 10000)) return;
        storage.save(data);
        frame.dirty = false;
        persisted = Date.now();
      }
      function report(label: string, cause: unknown) {
        frame.failure = `${label}: ${message(cause)}`;
        console.warn('[usage-history] failed to read usage of', label, message(cause));
      }
      const known = new Set(projects.map(p => p.id));
      if (!full) for (const sessionID of changes) {
        try {
          unread.add(data.sessionProjects?.[sessionID] ?? (await request(signal => client.session.get({ sessionID }, { signal }), discovery)).projectID);
        } catch (cause) {
          if (!isSessionNotFound(cause)) { report('changed session', cause); events.changes.add(sessionID); }
        }
      }
      for (const id of full ? known : retry) unread.add(id);
      for (const project of projects) {
        if (signal.aborted) return;
        if (!discover(frame, project)) continue;
        try {
          listed.set(project.id, await request(async signal => {
            const sessions: SessionInfo[] = [];
            let cursor: string | undefined;
            do {
              const page = await client.session.list(cursor ? { cursor } : { project: project.id, limit: 1000 }, { signal });
              sessions.push(...page.data);
              cursor = page.data.length === 1000 ? page.cursor.next ?? undefined : undefined;
            } while (cursor);
            return sessions;
          }, discovery));
        } catch (cause) {
          if (signal.aborted) return;
          report(project.canonical, cause);
          failed(frame, project, 'list', cause instanceof Deadline);
        }
      }
      const owners = await request(signal => resolveOwners(client, data, listed, known, signal), discovery);
      if (signal.aborted) return;
      if (owners.failures.length) report('moved sessions', owners.failures[0]);
      attempted = [...unread];
      ownership(frame, owners);
      async function readProjects(moving: boolean) {
        for (const project of projects) {
          if (signal.aborted || frame.timedOut || events.generation !== generation) return;
          const id = project.id;
          const sessions = ready(frame, id, moving);
          const state = data.projects[id];
          if (!sessions || !state) continue;
          const before = state.cursor;
          const stats = ({ from, to }: { from?: number; to: number }) => request(signal =>
            client.experimental.session.stats({ from, to, project: id, timezone: zone, tools: 'none' }, { signal }));
          try {
            let changed = false;
            for (;;) {
              const span = windowFor(frame, id, sessions);
              for (const order of schedule(frame, span, await stats(span))) {
                if (signal.aborted) return;
                answer(frame, span, order.date, await stats(order));
              }
              if (events.generation !== generation) return;
              changed = apply(frame, span, id, changed, before);
              if (!span.backfill) break;
              save(false);
            }
            slow.delete(id);
            if (!signal.aborted) unread.delete(id);
          } catch (cause) {
            if (signal.aborted) return;
            report(project.canonical, cause);
            failed(frame, project, 'stats', cause instanceof Deadline, before);
          }
          save(false);
        }
      }
      await readProjects(false);
      if (signal.aborted) return;
      if (owners.moves.length && !frame.timedOut) {
        save();
        for (const item of owners.moves) {
          if (signal.aborted) break;
          if (!moveReady(frame, item)) continue;
          const { session, from, to } = item;
          try {
            const usage = await request(signal => readSessionUsage(client, session, signal));
            transferSession(data, session.id, from, to, usage, started);
            slowMoves.delete(session.id);
            frame.dirty = true;
          } catch (cause) {
            if (signal.aborted) break;
            const gone = isSessionNotFound(cause);
            if (!gone) report(data.projects[to]?.canonical ?? to, cause);
            failed(frame, item, gone ? 'gone' : 'move', cause instanceof Deadline);
          }
        }
        save();
        await readProjects(true);
        if (signal.aborted) return;
      }
      for (const id of owners.blocked) unread.add(id);
      save();
      saved = true;
      if (full) syncedAt = started;
      error = frame.failure;
    } catch (cause) {
      if (signal.aborted) return;
      error = message(cause);
      throw cause;
    } finally {
      controller = undefined;
      if (!saved) storage.invalidate();
      if (attempted) {
        for (const id of saved ? unread : attempted) retries.add(id);
      } else {
        if (full) events.due = true;
        for (const id of changes) events.changes.add(id);
        for (const id of retry) retries.add(id);
      }
      storage.release();
    }
  }
  function launch(full: boolean) {
    if (stopped) return Promise.resolve();
    const promise = run(full).finally(() => { running = undefined; });
    running = { full, promise };
    return promise;
  }
  function sync(): Promise<void> {
    if (!running) return launch(true);
    if (running.full) return running.promise;
    return queued ??= running.promise.catch(() => undefined).then(() => { queued = undefined; return sync(); });
  }
  const background = (promise: Promise<void>) => { void promise.catch(cause => console.warn('[usage-history] sync failed:', message(cause))); };
  function flush() {
    pending = undefined;
    if (running) {
      if (!again) {
        again = true;
        void running.promise.catch(() => undefined).then(() => { again = false; flush(); });
      }
    } else if (events.due) background(sync());
    else if (events.changes.size || retries.size) background(launch(false));
  }
  function notify(payload: HubPayload, status: boolean) {
    if (observe(events, payload, status) && !pending) pending = setTimeout(flush, eventSyncDelayMs).unref();
  }
  return {
    start() {
      stopped = false;
      const initial = setTimeout(() => background(sync()), startDelayMs).unref();
      const interval = setInterval(() => background(sync()), syncIntervalMs).unref();
      dispose.push(() => clearTimeout(initial), () => clearInterval(interval));
      if (hub) {
        dispose.push(hub.subscribeEvent(event => notify(event?.payload, false)));
        if (hub.subscribeStatus) dispose.push(hub.subscribeStatus(event => notify(event, true)));
      }
    },
    async stop() {
      stopped = true;
      clearTimeout(pending);
      pending = undefined;
      for (const stop of dispose.splice(0)) stop();
      controller?.abort();
      await running?.promise.catch(() => undefined);
    },
    sync,
    async syncIfStale() {
      if (running?.full) return running.promise;
      if (syncedAt === null || now() - syncedAt >= 60000 || error !== null) return sync();
    },
    status,
    read: range => ({ ...status(), ...readHistoryRange(storage.load(false).data, range, chatRoots, storageIdOf) }),
  };
};
