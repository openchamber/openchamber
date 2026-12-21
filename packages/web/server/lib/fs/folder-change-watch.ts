import { watch } from 'node:fs';

export interface FolderWatchTimer {
  unref?: () => void;
}

export interface FolderWatchTimers<Timer extends FolderWatchTimer> {
  setTimeout: (callback: () => void | Promise<void>, delay: number) => Timer;
  setInterval: (callback: () => void | Promise<void>, delay: number) => Timer;
  clearTimeout: (timer: Timer | undefined) => void;
  clearInterval: (timer: Timer) => void;
}

interface FolderWatcher {
  close: () => void;
  on: (event: 'error' | 'close', listener: () => void) => FolderWatcher;
}

interface FolderChangeWatchOptions {
  root: string;
  additionalRoots?: readonly string[];
  resolveAdditionalRoots?: (() => Promise<readonly string[]>) | undefined;
  fingerprint: () => Promise<string>;
  onChange: () => void;
  pollMs: number;
  recursive?: boolean;
  fsWatch?: ((root: string, options: { recursive: boolean; persistent: boolean }, listener: () => void) => FolderWatcher) | undefined;
  logger?: Pick<Console, 'warn'>;
}

const hasWatchErrorMessage = (error: unknown): error is { message?: unknown } => (
  error !== null && (typeof error === 'object' || typeof error === 'function')
);

const SAFETY_POLL_MS = 30_000;

const watchFolder = <Timer extends FolderWatchTimer>({
  root, additionalRoots = [], resolveAdditionalRoots, fingerprint, onChange, pollMs, recursive = false, fsWatch = watch,
  logger = console,
}: FolderChangeWatchOptions, timers: FolderWatchTimers<Timer>) => {
  let extraRoots = [...new Set(additionalRoots)].filter((watchedRoot) => watchedRoot !== root);
  const watchedRoots = () => [root, ...extraRoots];
  const watchers = new Map<string, FolderWatcher>();
  let pending: Timer | null = null;
  let running: Promise<void> | null = null;
  let stopped = false;
  let reported: string | null = null;
  let seen: string | null = null;

  const schedule = () => {
    if (stopped || pending !== null) return;
    pending = timers.setTimeout(() => {
      pending = null;
      return check();
    }, pollMs);
    pending.unref?.();
  };

  const closeWatcher = (watchedRoot: string) => {
    const previous = watchers.get(watchedRoot);
    watchers.delete(watchedRoot);
    previous?.close();
  };

  const closeWatchers = () => {
    for (const watchedRoot of [...watchers.keys()]) closeWatcher(watchedRoot);
  };

  const openWatcher = (watchedRoot: string) => {
    if (stopped || watchers.has(watchedRoot)) return;
    try {
      const next = fsWatch(watchedRoot, { recursive, persistent: false }, schedule);
      watchers.set(watchedRoot, next);
      next.on('error', () => {
        if (watchers.get(watchedRoot) !== next) return;
        closeWatcher(watchedRoot);
        schedule();
      });
      next.on('close', () => {
        if (watchers.get(watchedRoot) !== next) return;
        watchers.delete(watchedRoot);
        schedule();
      });
    } catch {
      schedule();
    }
  };

  const syncExtraRoots = (nextRoots: readonly string[]) => {
    const normalized = [...new Set(nextRoots)].filter((watchedRoot) => watchedRoot !== root);
    const nextSet = new Set(normalized);
    for (const watchedRoot of [...extraRoots]) {
      if (!nextSet.has(watchedRoot)) closeWatcher(watchedRoot);
    }
    extraRoots = normalized;
    for (const watchedRoot of extraRoots) openWatcher(watchedRoot);
  };

  const arm = () => {
    closeWatchers();
    if (stopped) return;
    for (const watchedRoot of watchedRoots()) openWatcher(watchedRoot);
  };

  const check = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (running) {
      schedule();
      return running;
    }
    running = (async () => {
      try {
        if (resolveAdditionalRoots) {
          try {
            syncExtraRoots(await resolveAdditionalRoots());
          } catch (error) {
            logger.warn('Failed to resolve a watched folder:', (hasWatchErrorMessage(error) ? error.message : undefined) ?? error);
          }
        }
        const current = await fingerprint();
        if (stopped) return;
        if (reported === null) {
          reported = seen = current;
          return;
        }
        const settled = current === seen;
        seen = current;
        if (!settled) schedule();
        else if (current !== reported) {
          await onChange();
          if (!stopped) reported = current;
        }
      } catch (error) {
        logger.warn('Failed to check a watched folder:', (hasWatchErrorMessage(error) ? error.message : undefined) ?? error);
      } finally {
        running = null;
        if (watchedRoots().some((watchedRoot) => !watchers.has(watchedRoot))) schedule();
      }
    })();
    return running;
  };

  arm();
  const ready = check();
  const safety = timers.setInterval(() => {
    arm();
    return check();
  }, SAFETY_POLL_MS);
  safety.unref?.();

  return {
    ready,
    check,
    stop: () => {
      stopped = true;
      closeWatchers();
      timers.clearTimeout(pending ?? undefined);
      pending = null;
      timers.clearInterval(safety);
    },
  };
};

export const createFolderChangeWatch = <Timer extends FolderWatchTimer = ReturnType<typeof setTimeout>>(
  options: FolderChangeWatchOptions & { timers?: FolderWatchTimers<Timer> | undefined },
) => options.timers === undefined
  ? watchFolder(options, globalThis)
  : watchFolder(options, options.timers);
