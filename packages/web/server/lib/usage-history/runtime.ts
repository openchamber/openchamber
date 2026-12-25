import fs from 'fs';
import path from 'path';
import { isDeepStrictEqual } from 'util';
import { OpenCode } from '@opencode/client';
import { z } from 'zod';
import type { SessionInfo, SessionStatsInfo } from '@opencode/client';
import { writeFileAtomic } from '../opencode/atomic-write.js';
import { DateTime } from '../shared/luxon.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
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
import {
  SETTLE_MS,
  dayBounds,
  dayKey,
  dayStart,
  isSessionNotFound,
  readSessionUsage,
  resolveOwners,
  statsTokens,
  transferSession,
  type DeadlineRunner,
} from './move.js';

const FILE_NAME = 'usage-history.json';
const LOCK_NAME = 'usage-history.lock';
const SYNC_INTERVAL_MS = 60 * 60 * 1000;
const START_DELAY_MS = 60 * 1000;
const FRESH_FOR_MS = 60 * 1000;
const EVENT_SYNC_DELAY_MS = 3 * 1000;
const REQUEST_TIMEOUT_MS = 30_000;
const STATS_TIMEOUT_MS = 4 * 60_000;
const CATCHING_UP_AFTER_MS = 2 * 24 * 60 * 60 * 1000;
const CATCH_UP_DAYS = 7;
const SESSION_PAGE_SIZE = 1000;
const PERSIST_EVERY_MS = 10_000;

type Client = ReturnType<typeof OpenCode.make>;
type EventHub = ReturnType<typeof createGlobalMessageStreamHub>;

export interface UsageHistoryOptions {
  dataDir: string;
  buildOpenCodeUrl: (route: string, query: string) => string;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  chatRoots?: readonly string[];
  storageIdOf?: (projectId: string) => string;
  globalEventHub?: Pick<EventHub, 'subscribeEvent'> & Partial<Pick<EventHub, 'subscribeStatus'>>;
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

const changedSessionSchema = z.object({ data: z.object({ sessionID: z.string().min(1) }) });

const usageChangeSchema = z.object({
  type: z.enum([
    'session.execution.succeeded',
    'session.execution.failed',
    'session.execution.interrupted',
    'session.deleted',
    'session.moved',
  ]),
});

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
  let running: { isFull: boolean; promise: Promise<void> } | null = null;
  let fullAfterRunning: Promise<void> | null = null;
  let stopped = false;
  let abort: AbortController | null = null;
  let startTimer: ReturnType<typeof setTimeout> | null = null;
  let intervalTimer: ReturnType<typeof setInterval> | null = null;
  let eventTimer: ReturnType<typeof setTimeout> | null = null;
  let syncAgain = false;
  let movesSeen = 0;
  let isFullDue = true;
  const changedSessions = new Set<string>();
  const unreadProjects = new Set<string>();
  const slowProjects = new Map<string, { message: string; retryAt: number }>();
  const slowMoves = new Map<string, number>();
  let unsubscribe: (() => void)[] = [];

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

  const listProjectSessions = async (opencode: Client, projectID: string, signal: AbortSignal) => {
    const sessions: SessionInfo[] = [];
    let cursor: string | undefined;
    do {
      const page = await opencode.session.list(cursor ? { cursor } : { project: projectID, limit: SESSION_PAGE_SIZE }, { signal });
      sessions.push(...page.data);
      cursor = page.data.length === SESSION_PAGE_SIZE ? page.cursor.next ?? undefined : undefined;
    } while (cursor);
    return sessions;
  };

  const syncProject = async (
    opencode: Client,
    data: HistoryFile,
    projectID: string,
    startedAt: number,
    signal: AbortSignal,
    sessions: readonly SessionInfo[],
    withDeadline: DeadlineRunner,
    ownersHold: () => boolean,
    onProgress: () => void,
  ) => {
    const state = data.projects[projectID];
    if (!state) return false;
    const zone = data.timeZone;
    const readStats = (input: { from?: number | undefined; to: number }) => withDeadline((requestSignal) =>
      opencode.experimental.session.stats({ ...input, project: projectID, timezone: zone, tools: 'none' }, { signal: requestSignal }));
    const firstSessionCreatedAt = () => {
      let earliest = startedAt;
      for (const session of sessions) earliest = Math.min(earliest, session.time.created);
      return earliest;
    };

    const baselines = data.baselines[projectID] ?? {};
    const cursorBefore = state.cursor;
    let wrote = false;
    let answeredAt: Record<string, number> = {};

    const readActiveDays = async (from: number | null, to: number) => {
      const overview = await readStats({ from: from ?? undefined, to });
      const reads = new Map<string, ProjectDay>();
      answeredAt = {};
      if (from !== null && dayStart(to - 1, zone) === from) {
        reads.set(dayKey(from, zone), toProjectDay(overview));
        answeredAt[dayKey(from, zone)] = now();
        return reads;
      }
      for (const { date } of overview.activity) {
        if (signal.aborted) return null;
        const bounds = dayBounds(date, zone);
        reads.set(date, toProjectDay(await readStats({ from: bounds.from, to: Math.min(bounds.to, to) })));
        answeredAt[date] = now();
      }
      return reads;
    };

    const apply = (reads: Map<string, ProjectDay>, from: number | null, to: number, cursor: number) => {
      const fromKey = from === null ? null : dayKey(from, zone);
      for (const date of Object.keys(baselines)) {
        if (!reads.has(date) && (fromKey === null || date >= fromKey) && dayBounds(date, zone).from < to) reads.set(date, emptyProjectDay());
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
      const cursorKey = dayKey(cursor, zone);
      for (const date of Object.keys(baselines)) {
        if (date < cursorKey) delete baselines[date];
      }
      if (Object.keys(baselines).length > 0) data.baselines[projectID] = baselines;
      else delete data.baselines[projectID];
      state.cursor = cursor;
    };

    const nextCursor = dayStart(startedAt - SETTLE_MS, zone);
    while (state.cursor === null || state.cursor < nextCursor) {
      const from = state.cursor;
      const end = Math.min(
        nextCursor,
        from === null ? dayStart(firstSessionCreatedAt(), zone) : dayStart(DateTime.fromMillis(from, { zone }).plus({ days: CATCH_UP_DAYS }).toMillis(), zone),
      );
      const reads = await readActiveDays(from, end);
      if (!reads || !ownersHold()) return wrote;
      apply(reads, from, end, end);
      onProgress();
    }
    const from = state.cursor;
    const reads = await readActiveDays(from, startedAt);
    if (!reads || !ownersHold()) return wrote;
    apply(reads, from, startedAt, nextCursor);
    if (wrote || state.cursor !== cursorBefore || !state.read) {
      state.read = { to: startedAt, answeredAt };
      wrote = true;
    }
    return wrote;
  };

  const projectsOfChanges = async (
    opencode: Client,
    data: HistoryFile,
    sessionIDs: readonly string[],
    withDeadline: DeadlineRunner,
    timeoutMs: number,
    onFailure: (sessionID: string, cause: unknown) => void,
  ) => {
    const affected = new Set<string>();
    for (const sessionID of sessionIDs) {
      const owner = data.sessionProjects?.[sessionID];
      if (owner) {
        affected.add(owner);
        continue;
      }
      try {
        affected.add((await withDeadline((signal) => opencode.session.get({ sessionID }, { signal }), timeoutMs)).projectID);
      } catch (cause) {
        if (!isSessionNotFound(cause)) onFailure(sessionID, cause);
      }
    }
    return affected;
  };

  const runSync = async (isFull: boolean) => {
    if (!acquireLock()) {
      history = null;
      changedSessions.clear();
      unreadProjects.clear();
      return;
    }
    const changes = [...changedSessions];
    const retries = [...unreadProjects];
    changedSessions.clear();
    unreadProjects.clear();
    if (isFull) isFullDue = false;
    let owed: Set<string> | null = null;
    let attempted: string[] = [];
    let isSaved = false;
    const controller = new AbortController();
    abort = controller;
    const startedAt = now();
    try {
      const data = load({ setAsideUnreadable: true });
      const opencode = client();
      const withDeadline: DeadlineRunner = async (read, timeoutMs = statsTimeoutMs) => {
        const deadline = AbortSignal.timeout(timeoutMs);
        try {
          return await read(AbortSignal.any([controller.signal, deadline]));
        } catch (cause) {
          if (deadline.aborted) throw new StatsTimeoutError(errorMessage(cause));
          throw cause;
        }
      };
      const projects = await opencode.project.list({ archived: true }, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) });
      const movesBefore = movesSeen;
      const ownersHold = () => movesSeen === movesBefore;
      let failure: string | null = null;
      let dirty = loadedNormalized;
      let persistedAt = Date.now();
      const save = () => {
        if (!dirty) return;
        persist(data);
        dirty = false;
        persistedAt = Date.now();
      };
      const checkpoint = (changed: boolean) => {
        dirty ||= changed;
        if (Date.now() - persistedAt >= PERSIST_EVERY_MS) save();
      };

      const projectSessions = new Map<string, SessionInfo[]>();
      const discoveryTimeoutMs = Math.min(REQUEST_TIMEOUT_MS, statsTimeoutMs);
      let timedOut = false;

      const reportFailure = (label: string, cause: unknown) => {
        failure = `${label}: ${errorMessage(cause)}`;
        console.warn('[usage-history] failed to read usage of', label, errorMessage(cause));
        return failure;
      };

      const included = isFull ? null : await projectsOfChanges(opencode, data, changes, withDeadline, discoveryTimeoutMs, (sessionID, cause) => {
        reportFailure('changed session', cause);
        changedSessions.add(sessionID);
      });
      if (controller.signal.aborted) return;
      for (const projectID of retries) included?.add(projectID);
      const unread = new Set(included ?? projects.map((project) => project.id));

      for (const project of projects) {
        if (controller.signal.aborted) return;
        const known = data.projects[project.id];
        const name = project.name?.trim() || null;
        if (!known || known.canonical !== project.canonical || known.name !== name) {
          data.projects[project.id] = { ...known, canonical: project.canonical, name, cursor: known?.cursor ?? null };
          dirty = true;
        }
        if (included && !included.has(project.id)) continue;
        const waiting = slowProjects.get(project.id);
        if (waiting && startedAt < waiting.retryAt) {
          failure = waiting.message;
          continue;
        }
        try {
          projectSessions.set(project.id, await withDeadline((signal) => listProjectSessions(opencode, project.id, signal), discoveryTimeoutMs));
        } catch (cause) {
          if (controller.signal.aborted) return;
          const message = reportFailure(project.canonical, cause);
          if (cause instanceof StatsTimeoutError) slowProjects.set(project.id, { message, retryAt: startedAt + syncIntervalMs });
        }
      }

      const projectIDs = new Set(projects.map((project) => project.id));
      const ownership = await withDeadline((signal) => resolveOwners(opencode, data, projectSessions, projectIDs, signal), discoveryTimeoutMs);
      if (controller.signal.aborted) return;
      for (const cause of ownership.failures.slice(0, 1)) reportFailure('moved sessions', cause);
      const { moves, blocked } = ownership;
      owed = unread;
      attempted = [...unread];
      if (!isDeepStrictEqual(data.sessionProjects ?? {}, ownership.owners) || !isDeepStrictEqual(data.sessionBounds ?? {}, ownership.bounds)) {
        data.sessionProjects = ownership.owners;
        data.sessionBounds = ownership.bounds;
        dirty = true;
      }

      const syncProjects = async (isIncluded: (projectID: string) => boolean) => {
        for (const project of projects) {
          if (controller.signal.aborted || timedOut || !ownersHold()) return;
          const sessions = projectSessions.get(project.id);
          const state = data.projects[project.id];
          if (!sessions || !state || blocked.has(project.id) || !isIncluded(project.id)) continue;
          const cursorBefore = state.cursor;
          const catchingUp = cursorBefore === null || startedAt - cursorBefore > CATCHING_UP_AFTER_MS;
          let changed = false;
          try {
            changed = await syncProject(opencode, data, project.id, startedAt, controller.signal, sessions, withDeadline, ownersHold, () => checkpoint(true));
            slowProjects.delete(project.id);
            if (ownersHold() && !controller.signal.aborted) unread.delete(project.id);
          } catch (cause) {
            if (controller.signal.aborted) return;
            const message = reportFailure(project.canonical, cause);
            timedOut = cause instanceof StatsTimeoutError;
            if (timedOut && catchingUp) slowProjects.set(project.id, { message, retryAt: startedAt + syncIntervalMs });
          }
          checkpoint(changed || cursorBefore !== state.cursor);
        }
      };

      const moving = new Set(moves.flatMap(({ from, to }) => [from, to]));
      await syncProjects((projectID) => !moving.has(projectID));
      if (controller.signal.aborted) return;

      if (moves.length > 0 && !timedOut) {
        save();
        let isSlow = false;
        for (const { session, from, to } of moves) {
          if (controller.signal.aborted) break;
          if (isSlow || startedAt < (slowMoves.get(session.id) ?? 0)) {
            failure ??= `${data.projects[to]?.canonical ?? to}: a moved session is still to be read`;
            blocked.add(from).add(to);
            continue;
          }
          try {
            const usage = await withDeadline((signal) => readSessionUsage(opencode, session, signal));
            transferSession(data, session.id, from, to, usage, startedAt);
            slowMoves.delete(session.id);
            dirty = true;
          } catch (cause) {
            if (controller.signal.aborted) break;
            if (isSessionNotFound(cause)) {
              delete data.sessionProjects?.[session.id];
              delete data.sessionBounds?.[session.id];
              dirty = true;
              continue;
            }
            reportFailure(data.projects[to]?.canonical ?? to, cause);
            blocked.add(from).add(to);
            isSlow = cause instanceof StatsTimeoutError;
            if (isSlow) slowMoves.set(session.id, startedAt + syncIntervalMs);
          }
        }
        save();
        await syncProjects((projectID) => moving.has(projectID));
        if (controller.signal.aborted) return;
      }
      for (const projectID of blocked) unread.add(projectID);
      save();
      isSaved = true;
      if (isFull) syncedAt = startedAt;
      lastError = failure;
    } catch (cause) {
      if (controller.signal.aborted) return;
      lastError = errorMessage(cause);
      throw cause;
    } finally {
      if (abort === controller) abort = null;
      if (!isSaved) history = null;
      if (owed) for (const projectID of isSaved ? owed : attempted) unreadProjects.add(projectID);
      else {
        if (isFull) isFullDue = true;
        for (const sessionID of changes) changedSessions.add(sessionID);
        for (const projectID of retries) unreadProjects.add(projectID);
      }
      releaseLock();
    }
  };

  const startSync = (isFull: boolean): Promise<void> => {
    if (stopped) return Promise.resolve();
    const promise = runSync(isFull).finally(() => {
      running = null;
    });
    running = { isFull, promise };
    return promise;
  };

  const sync = (): Promise<void> => {
    if (!running) return startSync(true);
    if (running.isFull) return running.promise;
    fullAfterRunning ??= running.promise.catch(() => undefined).then(() => {
      fullAfterRunning = null;
      return sync();
    });
    return fullAfterRunning;
  };

  const syncIfStale = async (): Promise<void> => {
    if (running?.isFull) return running.promise;
    if (syncedAt !== null && now() - syncedAt < FRESH_FOR_MS && lastError === null) return;
    return sync();
  };

  const inBackground = (promise: Promise<void>) => {
    void promise.catch((cause) => console.warn('[usage-history] sync failed:', errorMessage(cause)));
  };

  const backgroundSync = () => inBackground(sync());

  const syncChanges = () => {
    if (isFullDue) backgroundSync();
    else if (changedSessions.size > 0 || unreadProjects.size > 0) inBackground(startSync(false));
  };

  const syncAfterChange = () => {
    if (!running) {
      syncChanges();
      return;
    }
    if (syncAgain) return;
    syncAgain = true;
    void running.promise.catch(() => undefined).finally(() => {
      syncAgain = false;
      syncAfterChange();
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
      const scheduleChanges = () => {
        if (eventTimer) return;
        eventTimer = setTimeout(() => {
          eventTimer = null;
          syncAfterChange();
        }, eventSyncDelayMs);
        eventTimer.unref?.();
      };
      const stopEvents = globalEventHub?.subscribeEvent((event) => {
        const change = usageChangeSchema.safeParse(event?.payload);
        if (!change.success) return;
        if (change.data.type === 'session.moved') movesSeen += 1;
        const session = changedSessionSchema.safeParse(event.payload);
        if (session.success) changedSessions.add(session.data.data.sessionID);
        else isFullDue = true;
        scheduleChanges();
      });
      let missedEvents = false;
      const stopStatus = globalEventHub?.subscribeStatus?.((status) => {
        if (status.type !== 'connect') missedEvents = true;
        else if (missedEvents) {
          missedEvents = false;
          isFullDue = true;
          scheduleChanges();
        }
      });
      unsubscribe = [stopEvents, stopStatus].filter((stop) => stop !== undefined);
    },
    async stop() {
      stopped = true;
      if (startTimer) clearTimeout(startTimer);
      if (intervalTimer) clearInterval(intervalTimer);
      if (eventTimer) clearTimeout(eventTimer);
      for (const stop of unsubscribe) stop();
      abort?.abort();
      await running?.promise.catch(() => undefined);
    },
    sync,
    syncIfStale,
    status,
    read(range: HistoryRange) {
      return { ...status(), ...readHistoryRange(load({ setAsideUnreadable: false }), range, chatRoots, storageIdOf) };
    },
  };
}
