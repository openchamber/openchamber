import React from 'react';
import { create } from 'zustand';

import { fetchUsageStats, fetchUsageTools, resolveUsageProjectID, type UsageStats, type UsageTools } from '@/lib/opencode/session-stats';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

import { isSameLocalDay, rangeKey, rangeWindow, type UsageCustomRange, type UsagePresetRange, type UsageRange } from './usageStatsModel';

export type UsageStatsRequest = { range: UsageRange; projectDirectory: string | null };

export type UsageStatsEntry = {
  stats: UsageStats | null;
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

const viewerTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export const usageStatsKey = (runtimeKey: string, request: UsageStatsRequest, timeZone: string = viewerTimeZone()): string =>
  `${runtimeKey}::${timeZone}::${rangeKey(request.range)}::${request.projectDirectory ?? '__all__'}`;

type UsageStatsStore = {
  entries: Record<string, UsageStatsEntry>;
  load: (request: UsageStatsRequest, options?: { force?: boolean }) => Promise<void>;
  toolEntries: Record<string, UsageToolsEntry>;
  toolsRequested: boolean;
  loadTools: (request: UsageStatsRequest, options?: { force?: boolean }) => Promise<void>;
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

const isExpiredToday = (request: UsageStatsRequest, entry: UsageStatsEntry | undefined, at: number): boolean =>
  request.range === '1d' && entry?.fetchedAt != null && !isSameLocalDay(entry.fetchedAt, at);

export function createUsageStatsStore(
  fetcher: UsageStatsFetcher,
  runtimeKey: () => string,
  now: () => number = Date.now,
  toolsFetcher: UsageToolsFetcher = fetchToolsFromOpencode,
  timeZone: () => string = viewerTimeZone,
) {
  let controller = new AbortController();
  const currentToolReads = new Map<string, symbol>();

  return create<UsageStatsStore>()((set, get) => {
    const patch = (key: string, next: Partial<UsageStatsEntry>) =>
      set((state) => {
        const previous = state.entries[key] ?? { stats: null, fetchedAt: null, loading: false, error: null };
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

    return {
      entries: {},
      toolEntries: {},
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
          patch(key, { stats: null, fetchedAt: null, loading: true, error: null });
          currentToolReads.delete(key);
          set((state) => {
            const { [key]: _expiredTools, ...toolEntries } = state.toolEntries;
            return { toolEntries };
          });
        } else {
          patch(key, { loading: true });
        }
        try {
          const query = { ...rangeWindow(request.range, new Date(startedAt)), timeZone: zone };
          const stats = await fetcher(request, query, signal);
          if (signal.aborted) return;
          patch(key, { stats, fetchedAt: startedAt, loading: false, error: null });
          if (get().toolsRequested) void loadToolsFor(request, zone, { force: Boolean(get().toolEntries[key]?.tools) });
        } catch (error) {
          if (signal.aborted) return;
          patch(key, { loading: false, error: error instanceof Error ? error.message : String(error) });
        }
      },

      loadTools: (request, options) => loadToolsFor(request, timeZone(), options),

      reset: () => {
        controller.abort();
        controller = new AbortController();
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
