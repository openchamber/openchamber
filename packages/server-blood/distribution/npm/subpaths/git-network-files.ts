import { constants, type Stats } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { awaitMutation, awaitPhase, operationError } from './lib/git/network-phase.js';
import { failureOf, stale, terminal, cancellationResult } from './git-network-transport.js';
import type { Processes } from './git-network-process.js';
import type { NetworkOperationsOptions, CheckoutActionsPlan, Completion, CopiedCheckoutEntry, ExecutionControls,
  PostCheckoutHookAction } from './lib/git/network-execution-contracts.js';
export const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('base64url');
const identity = (stats: Stats) => `${stats.dev}:${stats.ino}`;
export const directoryIdentity = (stats: Stats, stable: boolean) => stable ? `${identity(stats)}:${stats.birthtimeMs}` : identity(stats);
const snapshot = (stats: Stats) => ({ identity: identity(stats), mode: stats.mode, size: stats.size, mtimeMs: stats.mtimeMs, ctimeMs: stats.ctimeMs });
export type Files = ReturnType<typeof networkFiles>;
export function networkFiles({ fsImpl: io = fs, pathImpl: paths = path, inheritedEnv = process.env, platform = process.platform }: NetworkOperationsOptions,
  { run }: Processes) {
  const remove = (root: string) => io.rm(root, { recursive: true, force: true });
  async function quarantineAndClean(target: string, operationId: string, matches: (file: string) => Promise<boolean>) {
    const root = await io.mkdtemp(paths.join(paths.dirname(target), `.openchamber-quarantine-${operationId}-`));
    const moved = paths.join(root, 'object');
    try { await io.rename(target, moved); }
    catch (cause) {
      await remove(root).catch(() => undefined);
      const missing = failureOf(cause).code === 'ENOENT';
      return { removed: missing, failed: !missing };
    }
    const owned = await matches(moved).catch(() => false);
    try {
      if (!owned) {
        const vacant = await io.lstat(target).then(() => false, cause => cause.code === 'ENOENT');
        if (!vacant) return { removed: false, failed: true };
        await io.rename(moved, target);
      }
      await remove(root);
      return { removed: owned, failed: false };
    } catch { return { removed: false, failed: true }; }
  }
  function checkout(destination: string, controls: ExecutionControls, deadline: number, stable: boolean) {
    const entries = new Map<string, CopiedCheckoutEntry>();
    async function copy(source: string, relative = '') {
      const names = await awaitPhase(() => io.readdir(source), controls, deadline);
      for (const name of names) {
        const key = paths.join(relative, name);
        const from = paths.join(source, name);
        const target = paths.join(destination, key);
        const stats = await awaitPhase(() => io.lstat(from), controls, deadline);
        if (stats.isDirectory()) {
          await awaitMutation(() => io.mkdir(target), controls, deadline, async () => {
            entries.set(key, { path: target, kind: 'directory', identity: directoryIdentity(await io.lstat(target), stable) });
          });
          await copy(from, key);
        } else if (stats.isSymbolicLink()) {
          const link = await awaitPhase(() => io.readlink(from), controls, deadline);
          await awaitMutation(() => io.symlink(link, target), controls, deadline, async () => {
            entries.set(key, { path: target, kind: 'symlink', link, snapshot: snapshot(await io.lstat(target)) });
          });
        } else if (stats.isFile()) {
          await awaitMutation(() => io.copyFile(from, target, constants.COPYFILE_EXCL), controls, deadline, async () => {
            entries.set(key, { path: target, kind: 'file', snapshot: snapshot(await io.lstat(target)), contentDigest: digest(await io.readFile(target)) });
          });
        } else throw operationError('CONFLICT', 'Clone checkout contains an unsupported filesystem entry', 409);
      }
    }
    async function matches(root: string, expected: string) {
      const stats = await io.lstat(root);
      if (!stats.isDirectory() || directoryIdentity(stats, stable) !== expected) return false;
      async function walk(relative: string): Promise<boolean> {
        for (const name of await io.readdir(paths.join(root, relative))) {
          const key = paths.join(relative, name);
          const item = entries.get(key);
          if (!item) return false;
          const file = paths.join(root, key);
          const actual = await io.lstat(file);
          if (item.kind === 'directory') {
            if (!actual.isDirectory() || directoryIdentity(actual, stable) !== item.identity || !await walk(key)) return false;
          } else {
            const state = snapshot(actual);
            const saved = item.snapshot;
            if (state.identity !== saved.identity || state.mode !== saved.mode || state.size !== saved.size ||
              state.mtimeMs !== saved.mtimeMs || state.ctimeMs !== saved.ctimeMs) return false;
            if (item.kind === 'symlink') {
              if (!actual.isSymbolicLink() || await io.readlink(file) !== item.link) return false;
            } else if (!actual.isFile() || digest(await io.readFile(file)) !== item.contentDigest) return false;
          }
          entries.delete(key);
        }
        return true;
      }
      return await walk('') && !entries.size;
    }
    return { copy, matches };
  }
  async function actions(plan: CheckoutActionsPlan, controls: ExecutionControls, deadline: number): Promise<Completion> {
    const roots: string[] = [];
    async function hook(action: PostCheckoutHookAction) {
      const root = await awaitMutation(() => io.mkdtemp(paths.join(os.tmpdir(), `openchamber-checkout-hook-${plan.operationId}-`)),
        controls, deadline, value => { roots.push(value); });
      await awaitMutation(() => io.chmod(root, 0o700), controls, deadline);
      const binary = paths.join(root, 'post-checkout');
      await awaitMutation(() => io.writeFile(binary, action.content, { flag: 'wx', mode: 0o500 }), controls, deadline);
      await awaitMutation(() => io.chmod(binary, 0o500), controls, deadline);
      const handle = await io.open(binary, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const stats = await awaitPhase(() => handle.stat(), controls, deadline);
        const bytes = await awaitPhase(() => handle.readFile(), controls, deadline);
        if (!stats.isFile() || (platform !== 'win32' && (stats.mode & 0o077)) || digest(bytes) !== action.contentDigest) {
          throw stale('Checkout hook snapshot verification failed');
        }
      } finally { await handle.close(); }
      return { binary, args: [plan.nullRef, plan.headSha, '1'], env: { ...inheritedEnv, GIT_DIR: action.gitDir, GIT_WORK_TREE: action.workTree } };
    }
    const windows = platform === 'win32';
    const shell = (command: string) => ({ binary: windows ? inheritedEnv.ComSpec || 'cmd.exe' : '/bin/sh',
      args: windows ? ['/d', '/s', '/c', command] : ['-c', command], env: { ...inheritedEnv } });
    let result: Completion;
    try {
      const inspected = await awaitPhase(plan.inspect, controls, deadline);
      if (inspected.digest !== plan.actionDigest) return terminal('conflicted', 'STALE_CONFIG', 'Checkout actions changed; nothing was run');
      await controls.markStepCompleted('validated');
      for (const action of inspected.actions) {
        const invocation = action.kind === 'post-checkout-hook' ? await hook(action) : shell(action.command);
        const outcome = await run({ ...invocation, cwd: plan.directory, controls, deadline });
        if (outcome.code !== 0 || outcome.cancelled || outcome.timedOut) throw operationError('UNKNOWN', 'Checkout action failed', 500, outcome);
      }
      result = { state: 'succeeded' };
    } catch (cause) {
      const error = failureOf(cause);
      if (error.cancelled || error.timedOut || controls.isCancellationRequested()) result = cancellationResult(plan, controls, cause);
      else result = error.code === 'STALE_CONFIG' ? terminal('conflicted', error.code, 'Checkout action failed') : terminal('failed', 'UNKNOWN', 'Checkout action failed');
    }
    for (const root of roots) {
      try { await awaitPhase(() => remove(root), undefined, Date.now() + 5000); }
      catch { if (result.state === 'succeeded') result = terminal('failed', 'UNKNOWN', 'Checkout hook cleanup failed'); }
    }
    return result;
  }
  return { io, paths, actions, checkout, quarantineAndClean };
}
