import type { DirtyHint, SyncAdapter } from './contracts.js';
import type { SyncStatusSnapshot } from './status.js';

export type ScheduleTimer = (callback: () => void, ms: number) => () => void;

export type SchedulerEngine = {
  syncNamespace(namespace: string, mode: 'full' | 'pull-only'): Promise<void>;
  status(): SyncStatusSnapshot;
};

export type SyncSchedulerOptions = {
  engine: SchedulerEngine;
  adapters: SyncAdapter[];
  isIdle: () => boolean;
  now?: () => number;
  schedule?: ScheduleTimer;
};

const IDLE_HOLD_MS = 60_000;
const IDLE_POLL_MS = 15_000;
const RESCAN_MS = 10 * 60_000;
const BACKOFF_MIN_MS = 5_000;
const BACKOFF_MAX_MS = 15 * 60_000;
const RETRYABLE = new Set(['offline', 'server_error', 'rate_limited']);

type Upload = { at: number; immediate: boolean; firstAt: number };

export const createSyncScheduler = (options: SyncSchedulerOptions) => {
  const now = options.now ?? Date.now;
  const schedule: ScheduleTimer = options.schedule ?? ((callback, ms) => {
    const handle = setTimeout(callback, ms);
    return () => clearTimeout(handle);
  });
  const adapters = new Map(options.adapters.map((adapter) => [adapter.namespace, adapter]));
  const uploads = new Map<string, Upload>();
  const pulls = new Map<string, number>();
  let idleSince: number | null = null;
  let backoffMs = 0;
  let cancelTimer: (() => void) | null = null;
  let running = false;
  let stopped = true;
  let lastFullRound = 0;

  const uploadDueAt = (namespace: string, upload: Upload): number => {
    const adapter = adapters.get(namespace);
    if (upload.immediate || adapter?.upload.mode !== 'idle') return upload.at;
    const idleReady = idleSince !== null ? idleSince + IDLE_HOLD_MS : Number.POSITIVE_INFINITY;
    return Math.min(upload.firstAt + adapter.upload.maxWaitMs, Math.max(idleReady, upload.at));
  };

  const nextWake = (): number => {
    const times = [...uploads].map(([namespace, upload]) => uploadDueAt(namespace, upload));
    times.push(...pulls.values(), lastFullRound + RESCAN_MS);
    if ([...uploads.keys()].some((namespace) => adapters.get(namespace)?.upload.mode === 'idle')) times.push(now() + IDLE_POLL_MS);
    return Math.max(now(), Math.min(...times));
  };

  const arm = () => {
    if (stopped) return;
    cancelTimer?.();
    cancelTimer = schedule(() => { void tick(); }, nextWake() - now());
  };

  const retryDelay = (): number | null => {
    const failing = Object.values(options.engine.status().namespaces).some((status) => status.error && RETRYABLE.has(status.error.code));
    if (!failing) return null;
    backoffMs = Math.min(BACKOFF_MAX_MS, backoffMs === 0 ? BACKOFF_MIN_MS : backoffMs * 2);
    return backoffMs;
  };

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      idleSince = options.isIdle() ? idleSince ?? now() : null;
      const rounds = new Map<string, 'full' | 'pull-only'>();
      for (const [namespace, upload] of uploads) {
        if (uploadDueAt(namespace, upload) <= now()) rounds.set(namespace, 'full');
      }
      for (const [namespace, at] of pulls) {
        if (at <= now() && !rounds.has(namespace)) rounds.set(namespace, adapters.get(namespace)?.upload.mode === 'idle' ? 'pull-only' : 'full');
      }
      if (now() >= lastFullRound + RESCAN_MS) {
        lastFullRound = now();
        for (const [namespace, adapter] of adapters) {
          if (!rounds.has(namespace)) rounds.set(namespace, adapter.upload.mode === 'idle' ? 'pull-only' : 'full');
        }
      }
      for (const [namespace, mode] of rounds) {
        if (stopped) break;
        pulls.delete(namespace);
        if (mode === 'full') uploads.delete(namespace);
        await options.engine.syncNamespace(namespace, mode);
      }
      const retry = rounds.size > 0 ? retryDelay() : null;
      if (retry !== null) {
        for (const [namespace, mode] of rounds) {
          if (mode === 'full') uploads.set(namespace, { at: now() + retry, immediate: true, firstAt: now() });
          else pulls.set(namespace, now() + retry);
        }
      } else if (rounds.size > 0) {
        backoffMs = 0;
      }
    } finally {
      running = false;
      arm();
    }
  };

  return {
    start() {
      stopped = false;
      lastFullRound = 0;
      arm();
    },
    stop() {
      stopped = true;
      cancelTimer?.();
      cancelTimer = null;
    },
    markDirty(namespace: string, hint?: DirtyHint) {
      const adapter = adapters.get(namespace);
      if (!adapter) return;
      const at = now();
      const immediate = hint?.origin === 'user';
      const firstAt = uploads.get(namespace)?.firstAt ?? at;
      uploads.set(namespace, { at: immediate || adapter.upload.mode === 'idle' ? at : at + adapter.upload.ms, immediate, firstAt });
      arm();
    },
    requestPull(namespace?: string) {
      for (const target of namespace ? [namespace] : [...adapters.keys()]) pulls.set(target, now());
      arm();
    },
  };
};
