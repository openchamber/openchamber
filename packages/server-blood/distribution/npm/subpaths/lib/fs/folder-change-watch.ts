import { watch } from 'node:fs';
import { dirname } from 'node:path';
import type * as contract from '../../../contracts/lib/fs/folder-change-watch.js';
import { binding } from '../../native.js';
import { field } from '../../fs-boundary.js';

type Options = Parameters<typeof contract.createFolderChangeWatch>[0];
type Watcher = ReturnType<NonNullable<Options['fsWatch']>>;
type Timer = contract.FolderWatchTimer;
type State = { seen: string | null; reported: string | null };
const observe = binding<(state: State, value: string) => 'retry' | 'notify' | undefined>('fs.fingerprint');

export const createFolderChangeWatch: typeof contract.createFolderChangeWatch = options =>
  options.timers ? attach(options, options.timers) : attach(options, globalThis);

function attach<T extends Timer>({
  root, additionalRoots = [], resolveAdditionalRoots, fingerprint, onChange, pollMs, fsWatch = watch,
  recursive = false, logger = console,
}: Omit<Options, 'timers'>, timers: contract.FolderWatchTimers<T>) {
  const active = new Map<string, Watcher>();
  const parents = new Map<string, Watcher>();
  const state: State = { seen: null, reported: null };
  let roots = new Set([root, ...additionalRoots]);
  let pending: T | undefined;
  let running: Promise<void> | undefined;
  let stopped = false;
  function schedule() {
    if (pending || stopped) return;
    pending = timers.setTimeout(() => { pending = undefined; return check(); }, pollMs);
    pending.unref?.();
  }
  function close(dir: string, map: Map<string, Watcher>) {
    const watcher = map.get(dir);
    if (map.delete(dir)) watcher?.close();
  }
  function release(dir: string) { close(dir, active); close(dir, parents); }
  function listen(dir: string, folder: string, map: Map<string, Watcher>) {
    const watcher = fsWatch(folder, { persistent: false, recursive: map === active && recursive }, schedule);
    map.set(dir, watcher);
    if (map === active) close(dir, parents);
    function lost() {
      if (map.get(dir) !== watcher) return;
      close(dir, map);
      schedule();
    }
    watcher.on('error', lost);
    watcher.on('close', () => {
      if (map === parents) return lost();
      if (map.get(dir) === watcher) { map.delete(dir); schedule(); }
    });
  }
  function missing(error: unknown) { return error instanceof Error && field(error, 'code') === 'ENOENT'; }
  function open(dir: string) {
    if (stopped || active.has(dir)) return;
    try { return listen(dir, dir, active); }
    catch (error) { if (!missing(error)) return schedule(); }
    close(dir, parents);
    for (let child = dir; dirname(child) !== child; child = dirname(child)) {
      try { listen(dir, dirname(child), parents); break; }
      catch (error) { if (!missing(error)) break; }
    }
    try { listen(dir, dir, active); schedule(); }
    catch { if (!parents.has(dir)) schedule(); }
  }
  function reset() {
    for (const dir of new Set([...active.keys(), ...parents.keys()])) release(dir);
    if (!stopped) roots.forEach(open);
  }
  async function sample() {
    try {
      if (resolveAdditionalRoots) {
        try {
          const next = new Set([root, ...await resolveAdditionalRoots()]);
          for (const dir of roots) if (!next.has(dir)) release(dir);
          roots = next;
          for (const dir of roots) if (dir !== root) open(dir);
        } catch (error) { logger.warn('Failed to resolve a watched folder:', field(error, 'message') ?? error); }
      }
      for (const dir of [...parents.keys()]) open(dir);
      const current = await fingerprint();
      if (stopped) return;
      const action = observe(state, current);
      if (action === 'retry') schedule();
      if (action === 'notify') {
        await onChange();
        if (!stopped) state.reported = current;
      }
    } catch (error) { logger.warn('Failed to check a watched folder:', field(error, 'message') ?? error); }
    finally {
      running = undefined;
      for (const dir of roots) if (!active.has(dir) && !parents.has(dir)) schedule();
    }
  }
  function check() {
    if (stopped) return Promise.resolve();
    if (running) schedule();
    return running ??= sample();
  }
  reset();
  const ready = check();
  const safety = timers.setInterval(() => { reset(); return check(); }, 30000);
  safety.unref?.();
  return {
    ready, check,
    stop() {
      stopped = true;
      reset();
      timers.clearTimeout(pending);
      pending = undefined;
      timers.clearInterval(safety);
    },
  };
}
