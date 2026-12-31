import { lstat } from 'node:fs/promises';
import { dirname, join, normalize, relative, resolve } from 'node:path';
import { binding } from './native.js';
import { DIRECTORY_UNREACHABLE } from './lib/directory-reachability/index.js';
import { realpathOf } from './lib/git/reachable-disk.js';
import { isInsideOrSameDirectory } from './lib/git/repository-paths.js';
import { inspectWorktreeCheckoutPhase, recoverRepairedWorktreeFailure } from './lib/git/worktree-population-recovery.js';
import { readProjectStartCommandStrict } from './lib/opencode/project-start-command.js';
import type { BootstrapStore, WorktreeBootstrapState as State, WorktreeRemovalInput } from './lib/git/service-contracts.js';

type API = typeof import('../contracts/lib/git/service.js');
type Operations = Pick<API, 'getWorktreeBootstrapGateStatus' | 'getWorktreeBootstrapStatus' |
  'completeWorktreeCheckoutHydration' | 'waitForActiveWorktreeBootstrap' | 'waitForWorktreeRemoval'>;
type Dispose = WorktreeRemovalInput['disposeInstance'];
type Code = State['errorCode'];
type Hydration = State['hydration'];
const state = binding<(status: string, phase: string, error?: string | null, hydration?: Hydration, code?: Code) => State>('git.bootstrapState');
const action = binding<(state: State | null | undefined) => 'pending' | 'absent' | 'failed' | 'hydrate' | 'other'>('git.bootstrapAction');
const ready = () => state('ready', 'setup-ready');
const message = 'Worktree bootstrap completion is unknown. Inspect the checkout and repair setup before use.';
const blocker = (phase: string) => state('failed', phase, message, undefined, 'OUTCOME_UNKNOWN');
const canonicalCase = (path: string) => process.platform === 'win32' ? normalize(path).toLowerCase() : normalize(path);
async function ancestor(path: string) {
  for (let cursor = path; ; cursor = dirname(cursor)) {
    const real = await realpathOf(cursor).catch(() => null);
    if (real || dirname(cursor) === cursor) return canonicalCase(join(real || cursor, relative(cursor, path)));
  }
}
async function gone(key: string, strict: boolean) {
  try { await lstat(key); return false; }
  catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return true;
    if (strict) throw error;
    return false;
  }
}
export async function disposeWorktree(dispose: Dispose, directory: string) {
  if (!dispose) return;
  try { await dispose(directory); }
  catch (error) {
    console.warn(`Failed to dispose the OpenCode instance for worktree ${directory}:`, error instanceof Error ? error.message : String(error));
  }
}
export function bootstrapOperations({ buildGitEnv, runGitCommand }: Pick<API, 'buildGitEnv' | 'runGitCommand'>, normalizeDirectory: (path: string) => string) {
  const states = new Map<string, State>();
  const rollback = new WeakSet<State>();
  const active = new Map<string, Set<Promise<void>>>();
  const gates = new Map<string, Promise<void>>();
  const removals = new Set<{ root: string; settled: Promise<void> }>();
  const cancellations = new Map<string, AbortController>();
  const absolute = (dir: string) => {
    const normalized = normalizeDirectory(dir);
    return normalized && resolve(normalized);
  };
  async function canonical(dir: string) {
    const path = absolute(dir);
    return path && canonicalCase(await realpathOf(path).catch(() => path));
  }
  async function required(dir: string) {
    const key = await canonical(dir);
    if (!key) throw new Error('Worktree directory is required');
    return key;
  }
  async function tasks(dir: string) {
    const key = absolute(dir);
    if (!key || active.has(key)) return active.get(key);
    const target = await canonical(key);
    for (const [path, jobs] of active) if (await canonical(path) === target) return jobs;
    return undefined;
  }
  const busy = async (dir: string) => !!await tasks(dir);
  const rolledBack = (value?: State) => !!value && rollback.has(value);
  const reclaimable = (value?: State) => value?.status === 'failed' && !rolledBack(value);
  const recovery = (disposeInstance?: Dispose) => ({
    buildGitEnv, runGitCommand, toCanonicalBootstrapStateKey: canonical, gitProbeTimeoutMs: 30000,
    worktreeBootstrapState: states, hasActiveWorktreeBootstrap: busy, isRolledBackAttemptFailure: rolledBack,
    createReadyState: ready, disposeInstance,
    hasPendingWorktreeSetup: async (path: string) => !!await readProjectStartCommandStrict(path),
  });
  async function forget(key: string, store?: BootstrapStore) {
    const current = states.get(key);
    if (rolledBack(current)) return false;
    if (store ? !await store.remove(key, { ifMissingFailed: true }) : current?.status !== 'failed' || !await gone(key, true)) return false;
    if (states.get(key) === current) states.delete(key);
    return true;
  }
  async function block(key: string) {
    const next = blocker(await inspectWorktreeCheckoutPhase(key, recovery()));
    states.set(key, next);
    return next;
  }
  async function adopt(key: string, value: State, store: BootstrapStore, dispose?: Dispose, recover = true) {
    const current = states.get(key);
    if (value.status === 'failed' && current && rolledBack(current)) return current;
    if (action(value) === 'pending' && !await busy(key)) {
      const next = await block(key);
      await store.write(key, next);
      return next;
    }
    states.set(key, value);
    if (value.status === 'failed' && !await busy(key) && await forget(key, store)) return states.get(key) ?? ready();
    return recover ? recoverRepairedWorktreeFailure(key, value, store, recovery(dispose)) : value;
  }
  const operations: Operations = {
    async getWorktreeBootstrapStatus(directory, { bootstrapStore: store, disposeInstance, recover = true } = {}) {
      const key = await required(directory);
      try {
        if (store) {
          const value = await store.read(key);
          if (value) return await adopt(key, value, store, disposeInstance, recover);
        }
        if (reclaimable(states.get(key)) && !await busy(key)) await forget(key, store);
        return states.get(key) ?? ready();
      } catch (error) {
        if (!store) throw error;
        const current = states.get(key);
        return current && rolledBack(current) ? current : block(key);
      }
    },
    async getWorktreeBootstrapGateStatus(directory, { bootstrapStore: store, disposeInstance } = {}) {
      const key = await required(directory);
      if (store && !states.has(key)) {
        let load = gates.get(key);
        if (!load) {
          load = (async () => {
            try {
              const value = await store.read(key);
              if (value && !states.has(key)) await adopt(key, value, store, disposeInstance);
            } catch (error) {
              if (error instanceof Error && 'code' in error && error.code === DIRECTORY_UNREACHABLE) gates.delete(key);
              console.warn(`[git] Could not read the saved setup state of ${key}:`, error instanceof Error ? error.message : error);
            }
          })();
          gates.set(key, load);
        }
        await load;
      }
      const current = states.get(key);
      if (reclaimable(current) && !await busy(key) && await gone(key, false)) {
        await forget(key, store).catch(() => false);
        return states.get(key) ?? ready();
      }
      return current ? recoverRepairedWorktreeFailure(key, current, store, recovery(disposeInstance)) : ready();
    },
    async completeWorktreeCheckoutHydration(directory, { bootstrapStore: store, disposeInstance } = {}) {
      const key = await required(directory);
      const recorded = store ? await store.read(key) : states.get(key);
      if (recorded?.status === 'failed' && recorded.hydration) await disposeWorktree(disposeInstance, directory);
      const value = store ? await store.completeHydration(key) : action(states.get(key)) === 'hydrate' ? ready() : null;
      if (value) states.set(key, value);
      return value;
    },
    async waitForActiveWorktreeBootstrap(directory) {
      for (;;) {
        const pending = await tasks(directory);
        if (!pending) return;
        await Promise.allSettled([...pending]);
      }
    },
    async waitForWorktreeRemoval(directory) {
      if (!removals.size) return;
      const key = absolute(directory);
      if (!key) return;
      const target = await ancestor(key);
      await Promise.all([...removals].filter(item => isInsideOrSameDirectory(item.root, target)).map(item => item.settled));
    },
  };
  return {
    operations, canonical, states, state, rollback, busy,
    async persist(directory: string, value: State, store?: BootstrapStore) {
      const key = await required(directory);
      states.set(key, value);
      if (!store) return value;
      try {
        const saved = await store.write(key, value);
        states.set(key, saved);
        return saved;
      } catch (cause) {
        const bootstrapStatus = blocker(value.phase === 'setup-ready' ? 'git-ready' : value.phase);
        states.set(key, bootstrapStatus);
        throw Object.assign(new Error(message, { cause }), { code: 'WORKTREE_BOOTSTRAP_PERSISTENCE_FAILED', bootstrapStatus });
      }
    },
    track(directory: string, controller: AbortController | null, job: Promise<void>) {
      const key = absolute(directory);
      if (controller) cancellations.set(key, controller);
      const group = active.get(key) ?? new Set<Promise<void>>();
      active.set(key, group);
      group.add(job);
      const done = () => {
        if (controller && cancellations.get(key) === controller) cancellations.delete(key);
        group.delete(job);
        if (!group.size && active.get(key) === group) active.delete(key);
      };
      void job.then(done, done);
    },
    async cancel(directory: string) {
      const key = await canonical(directory);
      for (const [dir, controller] of cancellations) if (await canonical(dir) === key) controller.abort();
    },
    removing(root: string) {
      let finish: (() => void) | undefined;
      const item = { root, settled: new Promise<void>(done => { finish = done; }) };
      removals.add(item);
      return () => { removals.delete(item); finish?.(); };
    },
  };
}
