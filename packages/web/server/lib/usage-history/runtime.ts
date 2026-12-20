import fs from 'fs';
import path from 'path';
import { isDeepStrictEqual } from 'util';
import { OpenCode } from '@opencode/client';
import { z } from 'zod';
import type { SessionStatsInfo } from '@opencode/client';
import { writeFileAtomic } from '../opencode/atomic-write.js';
import { DateTime } from '../shared/luxon.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { JsonValue } from '../event-stream/contracts.js';
import {
  accumulateProjectDay,
  emptyHistory,
  emptyProjectDay,
  historyFileSchema,
  isEmptyProjectDay,
  nonnegativeCount,
  readHistoryRange,
  type HistoryFile,
  type HistoryRange,
  type ProjectDay,
  type UsageTokens,
} from './history.js';

const FILE_NAME = 'usage-history.json';
const LOCK_NAME = 'usage-history.lock';
const SYNC_INTERVAL_MS = 60 * 60 * 1000;
const START_DELAY_MS = 60 * 1000;
const FRESH_FOR_MS = 60 * 1000;
const SETTLE_MS = 60 * 60 * 1000;
const EVENT_SYNC_DELAY_MS = 3 * 1000;
const REQUEST_TIMEOUT_MS = 30_000;
const STATS_TIMEOUT_MS = 4 * 60_000;
const CATCHING_UP_AFTER_MS = 2 * 24 * 60 * 60 * 1000;
const CATCH_UP_DAYS = 7;
const SESSION_PAGE_SIZE = 1000;
const PERSIST_EVERY_MS = 10_000;

type Client = ReturnType<typeof OpenCode.make>;

export interface UsageHistoryOptions {
  dataDir: string;
  buildOpenCodeUrl: (route: string, query: string) => string;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  chatRoots?: readonly string[];
  storageIdOf?: (projectId: string) => string;
  globalEventHub?: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'subscribeEvent'>;
  now?: () => number;
  timeZone?: () => string;
  syncIntervalMs?: number;
  startDelayMs?: number;
  eventSyncDelayMs?: number;
  statsTimeoutMs?: number;
}

export interface UsageHistoryStatus {
  syncedAt: number | null;
  syncing: boolean;
  error: string | null;
}

const statsTokens = (tokens: SessionStatsInfo['tokens']): UsageTokens => ({
  input: nonnegativeCount(tokens.input),
  output: nonnegativeCount(tokens.output),
  reasoning: nonnegativeCount(tokens.reasoning),
  cacheRead: nonnegativeCount(tokens.cache.read),
  cacheWrite: nonnegativeCount(tokens.cache.write),
});

const toProjectDay = (info: SessionStatsInfo): ProjectDay => {
  const models = info.models.map((entry) => ({
    providerID: entry.model.providerID,
    modelID: entry.model.id,
    variant: entry.model.variant ?? null,
    steps: nonnegativeCount(entry.steps),
    tokens: statsTokens(entry.tokens),
    cost: nonnegativeCount(entry.cost),
  }));
  const total = statsTokens(info.tokens);
  const attributed = (field: keyof UsageTokens) => models.reduce((sum, model) => sum + model.tokens[field], 0);
  const rest = (field: keyof UsageTokens) => Math.max(0, total[field] - attributed(field));
  return {
    sessions: nonnegativeCount(info.sessions),
    subagents: nonnegativeCount(info.subagents),
    prompts: nonnegativeCount(info.prompts),
    steps: nonnegativeCount(info.steps),
    models,
    unattributed: {
      tokens: { input: rest('input'), output: rest('output'), reasoning: rest('reasoning'), cacheRead: rest('cacheRead'), cacheWrite: rest('cacheWrite') },
      cost: Math.max(0, nonnegativeCount(info.cost) - models.reduce((sum, model) => sum + model.cost, 0)),
    },
  };
};

const errorMessage = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

class StatsTimeoutError extends Error {}

const codedErrorSchema = z.object({ code: z.string() });

const errorCode = (cause: unknown) => {
  const parsed = codedErrorSchema.safeParse(cause);
  return parsed.success ? parsed.data.code : null;
};

const usageChangeSchema = z.object({
  type: z.enum(['session.execution.succeeded', 'session.execution.failed', 'session.execution.interrupted', 'session.deleted']),
});

const changesUsage = (payload: JsonValue | undefined) => usageChangeSchema.safeParse(payload).success;

const isProcessAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (cause) {
    return errorCode(cause) === 'EPERM';
  }
};

export function createUsageHistoryRuntime({
  dataDir,
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  chatRoots = [],
  storageIdOf,
  globalEventHub,
  now = Date.now,
  timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  syncIntervalMs = SYNC_INTERVAL_MS,
  startDelayMs = START_DELAY_MS,
  eventSyncDelayMs = EVENT_SYNC_DELAY_MS,
  statsTimeoutMs = STATS_TIMEOUT_MS,
}: UsageHistoryOptions) {
  const filePath = path.join(dataDir, FILE_NAME);
  const lockPath = path.join(dataDir, LOCK_NAME);
  let history: HistoryFile | null = null;
  let loadedMtime: number | null = null;
  let loadedNormalized = false;
  let syncedAt: number | null = null;
  let lastError: string | null = null;
  let running: Promise<void> | null = null;
  let stopped = false;
  let abort: AbortController | null = null;
  let startTimer: ReturnType<typeof setTimeout> | null = null;
  let intervalTimer: ReturnType<typeof setInterval> | null = null;
  let eventTimer: ReturnType<typeof setTimeout> | null = null;
  let syncAgain = false;
  const slowProjects = new Map<string, { message: string; retryAt: number }>();
  let unsubscribe: (() => void) | null = null;

  const fileMtime = () => {
    try {
      return fs.statSync(filePath).mtimeMs;
    } catch (cause) {
      if (errorCode(cause) === 'ENOENT') return null;
      throw cause;
    }
  };

  const load = ({ setAsideUnreadable }: { setAsideUnreadable: boolean }): HistoryFile => {
    const mtime = fileMtime();
    if (history && mtime === loadedMtime) return history;
    if (mtime === null) {
      history = emptyHistory(timeZone());
      loadedMtime = null;
      loadedNormalized = false;
      return history;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = (() => {
      try {
        const rawData = JSON.parse(raw);
        const result = historyFileSchema.safeParse(rawData);
        return result.success ? { data: result.data, normalized: !isDeepStrictEqual(rawData, result.data) } : null;
      } catch {
        return null;
      }
    })();
    if (parsed) {
      history = parsed.data;
      loadedMtime = mtime;
      loadedNormalized = parsed.normalized;
      return history;
    }
    if (!setAsideUnreadable) return emptyHistory(timeZone());
    fs.renameSync(filePath, `${filePath}.unreadable-${now()}`);
    history = emptyHistory(timeZone());
    loadedMtime = null;
    loadedNormalized = false;
    return history;
  };

  const persist = (data: HistoryFile) => {
    fs.mkdirSync(dataDir, { recursive: true });
    try {
      writeFileAtomic(filePath, JSON.stringify(historyFileSchema.parse(data)));
      loadedMtime = fileMtime();
      loadedNormalized = false;
    } catch (cause) {
      history = null;
      loadedMtime = null;
      loadedNormalized = false;
      throw cause;
    }
  };

  const acquireLock = (): boolean => {
    fs.mkdirSync(dataDir, { recursive: true });
    const claim = `${lockPath}.${process.pid}`;
    fs.writeFileSync(claim, String(process.pid));
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          fs.linkSync(claim, lockPath);
          return true;
        } catch (cause) {
          if (errorCode(cause) !== 'EEXIST') throw cause;
          const holder = Number(fs.readFileSync(lockPath, 'utf8'));
          if (Number.isInteger(holder) && holder > 0 && holder !== process.pid && isProcessAlive(holder)) return false;
          fs.rmSync(lockPath, { force: true });
        }
      }
      return false;
    } finally {
      fs.rmSync(claim, { force: true });
    }
  };

  const releaseLock = () => {
    try {
      if (Number(fs.readFileSync(lockPath, 'utf8')) === process.pid) fs.rmSync(lockPath, { force: true });
    } catch {
      return;
    }
  };

  const client = (): Client => OpenCode.make({
    baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''),
    headers: { ...getOpenCodeAuthHeaders() },
  });

  const syncProject = async (
    opencode: Client,
    data: HistoryFile,
    projectID: string,
    startedAt: number,
    signal: AbortSignal,
    onProgress: () => void,
  ) => {
    const state = data.projects[projectID];
    if (!state) return false;
    const zone = data.timeZone;
    const midnight = { hour: 0, minute: 0, second: 0, millisecond: 0 };
    const dayStart = (time: number) => DateTime.fromMillis(time, { zone }).set(midnight).toMillis();
    const dayKey = (time: number) => DateTime.fromMillis(time, { zone }).toFormat('yyyy-MM-dd');
    const dayBounds = (key: string) => {
      const start = DateTime.fromFormat(key, 'yyyy-MM-dd', { zone });
      const next = DateTime.fromFormat(start.plus({ days: 1 }).toFormat('yyyy-MM-dd'), 'yyyy-MM-dd', { zone });
      return { from: start.toMillis(), to: next.toMillis() };
    };
    const withDeadline = async <T>(read: (signal: AbortSignal) => Promise<T>) => {
      const deadline = AbortSignal.timeout(statsTimeoutMs);
      try {
        return await read(AbortSignal.any([signal, deadline]));
      } catch (cause) {
        if (deadline.aborted) throw new StatsTimeoutError(errorMessage(cause));
        throw cause;
      }
    };
    const readStats = (input: { from?: number | undefined; to: number }) => withDeadline((requestSignal) =>
      opencode.experimental.session.stats({ ...input, project: projectID, timezone: zone, tools: 'none' }, { signal: requestSignal }));
    const firstSessionCreatedAt = async () => {
      let earliest = startedAt;
      let cursor: string | undefined;
      do {
        const page = await withDeadline((requestSignal) =>
          opencode.session.list(cursor ? { cursor } : { project: projectID, limit: SESSION_PAGE_SIZE }, { signal: requestSignal }));
        for (const session of page.data) earliest = Math.min(earliest, session.time.created);
        cursor = page.data.length === SESSION_PAGE_SIZE ? page.cursor.next ?? undefined : undefined;
      } while (cursor);
      return earliest;
    };

    const baselines = data.baselines[projectID] ?? {};
    let wrote = false;

    const readActiveDays = async (from: number | null, to: number) => {
      const overview = await readStats({ from: from ?? undefined, to });
      const reads = new Map<string, ProjectDay>();
      if (from !== null && dayStart(to - 1) === from) {
        reads.set(dayKey(from), toProjectDay(overview));
        return reads;
      }
      for (const { date } of overview.activity) {
        if (signal.aborted) return null;
        const bounds = dayBounds(date);
        reads.set(date, toProjectDay(await readStats({ from: bounds.from, to: Math.min(bounds.to, to) })));
      }
      return reads;
    };

    const apply = (reads: Map<string, ProjectDay>, from: number | null, to: number, cursor: number) => {
      const fromKey = from === null ? null : dayKey(from);
      for (const date of Object.keys(baselines)) {
        if (!reads.has(date) && (fromKey === null || date >= fromKey) && dayBounds(date).from < to) reads.set(date, emptyProjectDay());
      }
      for (const [date, read] of reads) {
        const day = data.days[date] ?? {};
        const kept = day[projectID];
        if (kept || !isEmptyProjectDay(read)) {
          const next = accumulateProjectDay(kept, baselines[date], read);
          if (!isDeepStrictEqual(next, kept)) wrote = true;
          day[projectID] = next;
          data.days[date] = day;
        }
        if (!isDeepStrictEqual(baselines[date], read) && (baselines[date] || !isEmptyProjectDay(read))) wrote = true;
        baselines[date] = read;
      }
      const cursorKey = dayKey(cursor);
      for (const date of Object.keys(baselines)) {
        if (date < cursorKey) delete baselines[date];
      }
      if (Object.keys(baselines).length > 0) data.baselines[projectID] = baselines;
      else delete data.baselines[projectID];
      state.cursor = cursor;
    };

    const nextCursor = dayStart(startedAt - SETTLE_MS);
    while (state.cursor === null || state.cursor < nextCursor) {
      const from = state.cursor;
      const end = Math.min(
        nextCursor,
        from === null ? dayStart(await firstSessionCreatedAt()) : dayStart(DateTime.fromMillis(from, { zone }).plus({ days: CATCH_UP_DAYS }).toMillis()),
      );
      const reads = await readActiveDays(from, end);
      if (!reads) return wrote;
      apply(reads, from, end, end);
      onProgress();
    }
    const from = state.cursor;
    const reads = await readActiveDays(from, startedAt);
    if (!reads) return wrote;
    apply(reads, from, startedAt, nextCursor);
    return wrote;
  };

  const runSync = async () => {
    if (!acquireLock()) {
      history = null;
      return;
    }
    const controller = new AbortController();
    abort = controller;
    const startedAt = now();
    try {
      history = null;
      const data = load({ setAsideUnreadable: true });
      const opencode = client();
      const projects = await opencode.project.list({ archived: true }, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) });
      let failure: string | null = null;
      let dirty = loadedNormalized;
      let persistedAt = Date.now();
      const checkpoint = (changed: boolean) => {
        dirty ||= changed;
        if (!dirty || Date.now() - persistedAt < PERSIST_EVERY_MS) return;
        persist(data);
        dirty = false;
        persistedAt = Date.now();
      };
      for (const project of projects) {
        if (controller.signal.aborted) return;
        const known = data.projects[project.id];
        const name = project.name?.trim() || null;
        const state = known && known.canonical === project.canonical && known.name === name
          ? known
          : { canonical: project.canonical, name, cursor: known?.cursor ?? null };
        let changed = state !== known;
        data.projects[project.id] = state;
        const waiting = slowProjects.get(project.id);
        let timedOut = false;
        const cursorBefore = state.cursor;
        const catchingUp = cursorBefore === null || startedAt - cursorBefore > CATCHING_UP_AFTER_MS;
        if (waiting && startedAt < waiting.retryAt) {
          failure = waiting.message;
        } else {
          try {
            if (await syncProject(opencode, data, project.id, startedAt, controller.signal, () => checkpoint(true))) changed = true;
            if (cursorBefore !== state.cursor) changed = true;
            slowProjects.delete(project.id);
          } catch (cause) {
            if (controller.signal.aborted) return;
            failure = `${project.canonical}: ${errorMessage(cause)}`;
            console.warn('[usage-history] failed to read usage of', project.canonical, errorMessage(cause));
            if (cause instanceof StatsTimeoutError) timedOut = true;
            if (timedOut && catchingUp) {
              slowProjects.set(project.id, { message: failure, retryAt: startedAt + syncIntervalMs });
            }
          }
        }
        checkpoint(changed);
        if (timedOut) break;
      }
      if (dirty) persist(data);
      syncedAt = startedAt;
      lastError = failure;
    } catch (cause) {
      if (controller.signal.aborted) return;
      lastError = errorMessage(cause);
      throw cause;
    } finally {
      if (abort === controller) abort = null;
      releaseLock();
    }
  };

  const sync = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    running ??= runSync().finally(() => {
      running = null;
    });
    return running;
  };

  const syncIfStale = async (): Promise<void> => {
    if (running) return running;
    if (syncedAt !== null && now() - syncedAt < FRESH_FOR_MS && lastError === null) return;
    return sync();
  };

  const backgroundSync = () => {
    void sync().catch((cause) => console.warn('[usage-history] sync failed:', errorMessage(cause)));
  };

  const syncAfterChange = () => {
    if (!running) {
      backgroundSync();
      return;
    }
    if (syncAgain) return;
    syncAgain = true;
    void running.catch(() => undefined).finally(() => {
      syncAgain = false;
      backgroundSync();
    });
  };

  const status = (): UsageHistoryStatus => ({ syncedAt, syncing: running !== null, error: lastError });

  return {
    start() {
      stopped = false;
      startTimer = setTimeout(backgroundSync, startDelayMs);
      startTimer.unref?.();
      intervalTimer = setInterval(backgroundSync, syncIntervalMs);
      intervalTimer.unref?.();
      unsubscribe = globalEventHub?.subscribeEvent((event) => {
        if (!changesUsage(event?.payload) || eventTimer) return;
        eventTimer = setTimeout(() => {
          eventTimer = null;
          syncAfterChange();
        }, eventSyncDelayMs);
        eventTimer.unref?.();
      }) ?? null;
    },
    async stop() {
      stopped = true;
      if (startTimer) clearTimeout(startTimer);
      if (intervalTimer) clearInterval(intervalTimer);
      if (eventTimer) clearTimeout(eventTimer);
      unsubscribe?.();
      abort?.abort();
      await running?.catch(() => undefined);
    },
    sync,
    syncIfStale,
    status,
    read(range: HistoryRange) {
      return { ...status(), ...readHistoryRange(load({ setAsideUnreadable: false }), range, chatRoots, storageIdOf) };
    },
  };
}
