import React from 'react';
import { create } from 'zustand';

import { fetchUsageStats, fetchUsageTools, resolveUsageProjectID, type UsageStats, type UsageTokens, type UsageTools } from '@/lib/opencode/session-stats';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

import {
  bucketWindowKey,
  isSameLocalDay,
  rangeKey,
  rangeWindow,
  type UsageCustomRange,
  type UsagePresetRange,
  type UsageRange,
} from './usageStatsModel';

export type UsageStatsRequest = { range: UsageRange; projectDirectory: string | null };

export type UsageStatsEntry = {
  stats: UsageStats | null;
  timeZone: string;
  fetchedAt: number | null;
  loading: boolean;
  error: string | null;
};

export type UsageStatsQuery = { from?: number; to?: number; timeZone: string };

export type UsageStatsFetcher = (request: UsageStatsRequest, query: UsageStatsQuery, signal: AbortSignal) => Promise<UsageStats>;

export type UsageToolsEntry = {
  tools: UsageTools | null;
  loading: boolean;
  error: string | null;
};

export type UsageToolsFetcher = (
  request: UsageStatsRequest,
  range: UsageStats['range'],
  timeZone: string,
  signal: AbortSignal,
) => Promise<UsageTools>;

export type UsageTokenBucket = { from: number; to: number };

export type UsageTokenEntry = {
  tokens: UsageTokens | null;
  loading: boolean;
  error: string | null;
};

export type UsageTokenFetcher = (
  bucket: UsageTokenBucket,
  projectID: string | undefined,
  timeZone: string,
  signal: AbortSignal,
) => Promise<UsageTokens>;

export type UsageProjectResolver = (directory: string) => Promise<string>;

const viewerTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export const usageStatsKey = (runtimeKey: string, request: UsageStatsRequest, timeZone: string = viewerTimeZone()): string =>
  `${runtimeKey}::${timeZone}::${rangeKey(request.range)}::${request.projectDirectory ?? '__all__'}`;

const usageTokenScope = (runtimeKey: string, timeZone: string, projectDirectory: string | null): string =>
  `${runtimeKey}::${timeZone}::${projectDirectory ?? '__all__'}::`;

export const usageTokenKey = (
  runtimeKey: string,
  timeZone: string,
  projectDirectory: string | null,
  bucket: UsageTokenBucket,
): string => `${usageTokenScope(runtimeKey, timeZone, projectDirectory)}${bucketWindowKey(bucket.from, bucket.to)}`;

type UsageStatsStore = {
  entries: Record<string, UsageStatsEntry>;
  load: (request: UsageStatsRequest, options?: { force?: boolean }) => Promise<void>;
  toolEntries: Record<string, UsageToolsEntry>;
  toolsRequested: boolean;
  loadTools: (request: UsageStatsRequest, options?: { force?: boolean }) => Promise<void>;
  tokenEntries: Record<string, UsageTokenEntry>;
  loadTokens: (
    buckets: readonly UsageTokenBucket[],
    projectDirectory: string | null,
    timeZone: string,
    options?: { force?: boolean; signal?: AbortSignal },
  ) => Promise<void>;
  reset: () => void;
};

const fetchFromOpencode: UsageStatsFetcher = async ({ projectDirectory }, { from, to, timeZone }, signal) => {
  const projectID = projectDirectory ? await resolveUsageProjectID(projectDirectory) : undefined;
  signal.throwIfAborted();
  return fetchUsageStats({ from, to, projectID, timezone: timeZone }, signal);
};

const fetchToolsFromOpencode: UsageToolsFetcher = async ({ projectDirectory }, window, timeZone, signal) => {
  const projectID = projectDirectory ? await resolveUsageProjectID(projectDirectory) : undefined;
  signal.throwIfAborted();
  return fetchUsageTools({ from: window.from, to: window.to, projectID, timezone: timeZone }, signal);
};

const TOKEN_READ_CONCURRENCY = 4;

const fetchTokenFromOpencode: UsageTokenFetcher = async (bucket, projectID, timeZone, signal) => {
  const stats = await fetchUsageStats({ from: bucket.from, to: bucket.to, projectID, timezone: timeZone }, signal);
  return stats.tokens;
};

const isExpiredToday = (request: UsageStatsRequest, entry: UsageStatsEntry | undefined, at: number): boolean =>
  request.range === '1d' && entry?.fetchedAt != null && !isSameLocalDay(entry.fetchedAt, at);

export function createUsageStatsStore(
  fetcher: UsageStatsFetcher,
  runtimeKey: () => string,
  now: () => number = Date.now,
  toolsFetcher: UsageToolsFetcher = fetchToolsFromOpencode,
  timeZone: () => string = viewerTimeZone,
  tokenFetcher: UsageTokenFetcher = fetchTokenFromOpencode,
  projectResolver: UsageProjectResolver = resolveUsageProjectID,
) {
  let controller = new AbortController();
  let tokenController = new AbortController();
  let tokenGeneration = 0;
  let tokenBatchScope: string | null = null;
  const currentToolReads = new Map<string, symbol>();

  return create<UsageStatsStore>()((set, get) => {
    const patch = (key: string, zone: string, next: Partial<UsageStatsEntry>) =>
      set((state) => {
        const previous = state.entries[key] ?? { stats: null, timeZone: zone, fetchedAt: null, loading: false, error: null };
        return { entries: { ...state.entries, [key]: { ...previous, ...next } } };
      });

    const patchTools = (key: string, next: Partial<UsageToolsEntry>) =>
      set((state) => {
        const previous = state.toolEntries[key] ?? { tools: null, loading: false, error: null };
        return { toolEntries: { ...state.toolEntries, [key]: { ...previous, ...next } } };
      });

    const loadToolsFor = async (request: UsageStatsRequest, zone: string, options?: { force?: boolean }) => {
      const key = usageStatsKey(runtimeKey(), request, zone);
      const window = get().entries[key]?.stats?.range;
      if (!window) return;
      set({ toolsRequested: true });
      const entry = get().toolEntries[key];
      if (entry?.loading) return;
      if (!options?.force && (entry?.tools || entry?.error)) return;

      const { signal } = controller;
      const read = Symbol('usage tools read');
      currentToolReads.set(key, read);
      const isDropped = () => signal.aborted || currentToolReads.get(key) !== read;
      patchTools(key, { loading: true });
      try {
        const tools = await toolsFetcher(request, window, zone, signal);
        if (isDropped()) return;
        patchTools(key, { tools, loading: false, error: null });
      } catch (error) {
        if (isDropped()) return;
        patchTools(key, { loading: false, error: error instanceof Error ? error.message : String(error) });
      }
    };

    const patchTokens = (key: string, next: Partial<UsageTokenEntry>) =>
      set((state) => {
        const previous = state.tokenEntries[key] ?? { tokens: null, loading: false, error: null };
        return { tokenEntries: { ...state.tokenEntries, [key]: { ...previous, ...next } } };
      });

    const dropTokenReads = () => {
      tokenController.abort();
      tokenController = new AbortController();
      tokenGeneration += 1;
      set({ tokenEntries: {} });
    };

    const dropTokenScope = (scope: string) => {
      if (tokenBatchScope === scope) {
        tokenController.abort();
        tokenGeneration += 1;
      }
      set((state) => ({
        tokenEntries: Object.fromEntries(Object.entries(state.tokenEntries).filter(([key]) => !key.startsWith(scope))),
      }));
    };

    return {
      entries: {},
      toolEntries: {},
      tokenEntries: {},
      toolsRequested: false,

      load: async (request, options) => {
        const zone = timeZone();
        const key = usageStatsKey(runtimeKey(), request, zone);
        const entry = get().entries[key];
        if (entry?.loading) return;
        const startedAt = now();
        const expired = isExpiredToday(request, entry, startedAt);
        if (!options?.force && !expired && (entry?.stats || entry?.error)) return;

        const { signal } = controller;
        if (expired) {
          patch(key, zone, { stats: null, fetchedAt: null, loading: true, error: null });
          currentToolReads.delete(key);
          set((state) => {
            const { [key]: _expiredTools, ...toolEntries } = state.toolEntries;
            return { toolEntries };
          });
        } else {
          patch(key, zone, { loading: true });
        }
        try {
          const query = { ...rangeWindow(request.range, new Date(startedAt)), timeZone: zone };
          const stats = await fetcher(request, query, signal);
          if (signal.aborted) return;
          patch(key, zone, { stats, fetchedAt: startedAt, loading: false, error: null });
          if (options?.force) dropTokenScope(usageTokenScope(runtimeKey(), zone, request.projectDirectory));
          if (get().toolsRequested) void loadToolsFor(request, zone, { force: Boolean(get().toolEntries[key]?.tools) });
        } catch (error) {
          if (signal.aborted) return;
          patch(key, zone, { loading: false, error: error instanceof Error ? error.message : String(error) });
        }
      },

      loadTools: (request, options) => loadToolsFor(request, timeZone(), options),

      loadTokens: async (buckets, projectDirectory, zone, options) => {
        if (buckets.length === 0) return;
        const runtime = runtimeKey();
        const unique = [...new Map(buckets.map((bucket) => [bucketWindowKey(bucket.from, bucket.to), bucket])).values()];
        const keyFor = (bucket: UsageTokenBucket) => usageTokenKey(runtime, zone, projectDirectory, bucket);

        tokenController.abort();
        const batchController = new AbortController();
        tokenController = batchController;
        tokenBatchScope = usageTokenScope(runtime, zone, projectDirectory);
        const generation = ++tokenGeneration;
        const { signal } = batchController;
        if (options?.signal?.aborted) return;
        options?.signal?.addEventListener('abort', () => batchController.abort(), { once: true });

        const toLoad = unique.filter((bucket) => {
          const entry = get().tokenEntries[keyFor(bucket)];
          if (!options?.force && (entry?.tokens || entry?.error)) return false;
          return true;
        });
        if (toLoad.length === 0) return;

        for (const bucket of toLoad) patchTokens(keyFor(bucket), { loading: true, error: null });
        const unsettled = new Set(toLoad.map(keyFor));
        signal.addEventListener('abort', () => {
          for (const key of unsettled) patchTokens(key, { loading: false });
        }, { once: true });

        let projectID: string | undefined;
        try {
          projectID = projectDirectory ? await projectResolver(projectDirectory) : undefined;
          signal.throwIfAborted();
        } catch (error) {
          if (signal.aborted || generation !== tokenGeneration) return;
          const message = error instanceof Error ? error.message : String(error);
          unsettled.clear();
          for (const bucket of toLoad) patchTokens(keyFor(bucket), { loading: false, error: message });
          return;
        }

        const queue = [...toLoad];
        const worker = async () => {
          for (;;) {
            if (signal.aborted || generation !== tokenGeneration) return;
            const bucket = queue.shift();
            if (!bucket) return;
            const key = keyFor(bucket);
            try {
              const tokens = await tokenFetcher(bucket, projectID, zone, signal);
              if (signal.aborted || generation !== tokenGeneration) return;
              unsettled.delete(key);
              patchTokens(key, { tokens, loading: false, error: null });
            } catch (error) {
              if (signal.aborted || generation !== tokenGeneration) return;
              unsettled.delete(key);
              patchTokens(key, { loading: false, error: error instanceof Error ? error.message : String(error) });
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(TOKEN_READ_CONCURRENCY, toLoad.length) }, () => worker()));
      },

      reset: () => {
        controller.abort();
        controller = new AbortController();
        dropTokenReads();
        set({ entries: {}, toolEntries: {} });
      },
    };
  });
}

export const useUsageStatsStore = createUsageStatsStore(fetchFromOpencode, getRuntimeKey);

const TODAY_CHECK_INTERVAL_MS = 60_000;

export function useTodayRollover(enabled: boolean, load: () => void): void {
  React.useEffect(() => {
    if (!enabled) return undefined;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') load();
    };
    const interval = window.setInterval(load, TODAY_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, load]);
}

export const selectUsageToolsEntry = (
  state: Pick<UsageStatsStore, 'toolEntries'>,
  request: UsageStatsRequest,
): UsageToolsEntry | undefined => state.toolEntries[usageStatsKey(getRuntimeKey(), request)];

export const selectUsageStatsEntry = (
  state: Pick<UsageStatsStore, 'entries'>,
  request: UsageStatsRequest,
): UsageStatsEntry | undefined => state.entries[usageStatsKey(getRuntimeKey(), request)];

subscribeRuntimeEndpointChanged(() => useUsageStatsStore.getState().reset());

type UsageRangeChoice = {
  range: UsageRange;
  lastCustom: UsageCustomRange | null;
  choosePreset: (range: UsagePresetRange) => void;
  applyCustom: (range: UsageCustomRange) => void;
};

export const useUsageRangeStore = create<UsageRangeChoice>()((set) => ({
  range: '30d',
  lastCustom: null,
  choosePreset: (range) => set({ range }),
  applyCustom: (range) => set({ range, lastCustom: range }),
}));
