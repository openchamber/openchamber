import { resolve } from 'node:path';
import { binding } from '../../native.js';
import { parseRemoteBranchRef } from './existing-branch-refs.js';
import type { ParsedRemoteBranchRef, RefreshRemoteRefResult } from '../../../contracts/lib/git/refresh-remote-ref.js';
export type * from '../../../contracts/lib/git/refresh-remote-ref.js';
type Factory = typeof import('../../../contracts/lib/git/refresh-remote-ref.js').createRemoteRefRefresher;
type Cache = Map<string, { lastAttemptAt: number; ttlMs: number; oid: string }>;
const plan = binding<(ref: ParsedRemoteBranchRef) => string[]>('git.fetchPlan');
const finish = binding<(cache: Cache, key: string, before: string, after: string, success: boolean) =>
  RefreshRemoteRefResult>('git.fetchResult');
const unchanged = (oid = '') => ({ updated: false, oid });

export const createRemoteRefRefresher: Factory = ({ createRepositoryGitContext, runGitCommand }) => {
  const pending = new Map<string, Promise<RefreshRemoteRefResult>>();
  const cache: Cache = new Map();
  return async (directory, ref, { force = false, fetchBranch } = {}) => {
    const name = String(ref || '').trim();
    if (!name || name.startsWith('refs/heads/')) return unchanged();
    const target = parseRemoteBranchRef(name);
    if (!target || target.branch === 'HEAD') return unchanged();
    const { git, repoRoot } = await createRepositoryGitContext(directory);
    const remotes = await git.getRemotes().catch(() => []);
    if (!remotes.some(item => item?.name === target.remote)) return unchanged();
    if (!(await runGitCommand(repoRoot, ['check-ref-format', `refs/heads/${target.branch}`])).success) return unchanged();
    const read = (...args: string[]) => git.raw(['rev-parse', ...args]).then(s => String(s || '').trim()).catch(() => '');
    const common = await read('--path-format=absolute', '--git-common-dir');
    const key = `${resolve(common || repoRoot)}\0${target.remote}\0${target.branch}`;
    const active = pending.get(key);
    if (active) return active;
    const prior = cache.get(key);
    if (!force && prior && Date.now() - prior.lastAttemptAt < prior.ttlMs) return unchanged(prior.oid);
    const oid = () => read('--verify', '--quiet', `${target.fullRef}^{commit}`);
    const task = oid().then(async before => {
      let ok;
      try {
        ok = fetchBranch ? await fetchBranch(directory, target)
          : (await runGitCommand(repoRoot, plan(target), { network: true, timeoutMs: 15_000 })).success;
      } catch { ok = false; }
      return finish(cache, key, before, ok ? await oid() : before, ok);
    }).finally(() => { if (pending.get(key) === task) pending.delete(key); });
    pending.set(key, task);
    return task;
  };
};
