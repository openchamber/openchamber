import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { binding } from '../../native.js';
import { withSourceControlFileLock } from '../source-control/file-lock.js';
import { hasSourceControlErrorCode } from '../source-control/input-guards.js';
import { DIRECTORY_UNREACHABLE, directoryReachability, directoryUnreachableError } from '../directory-reachability/index.js';
import { belongsToRepository, listRecordedWorktrees, type IntegrateCheckout, type IntegrateConflictFields, type createIntegrateCheckouts } from './integrate-checkouts.js';
import { listIntegrateProjects, moveSessionsOut, onIntegrateSessionsReady, type IntegrateSessionsMove } from './integrate-sessions.js';
import { isInsideOrSameDirectory } from './repository-paths.js';
import { assertRepositoryReachable, realpathOf } from './reachable-disk.js';
import { findUnpickedCommits } from './integrate-progress.js';
import type { createIntegratePublisher } from './integrate-publish.js';
import type { GitCommandResult, IntegratePlanInput, IntegrateStateInput } from './service-contracts.js';
import type { IntegrateConflictDetails } from '../../../contracts/lib/git/integrate.js';
export type { IntegrateConflictDetails };

type Contract = typeof import('../../../contracts/lib/git/integrate.js');
type Dependencies = Omit<Parameters<Contract['createIntegration']>[0], 'checkouts' | 'publisher'> & {
  checkouts: ReturnType<typeof createIntegrateCheckouts>;
  publisher: ReturnType<typeof createIntegratePublisher>;
};
type Conflict = Awaited<ReturnType<ReturnType<Contract['createIntegration']>['listIntegrateConflicts']>>[number];
type Finish = NonNullable<IntegrateConflictFields['finish']>;
type Outcome = Exclude<Finish['outcome'], 'publishing'>;
type Plan = { repoRoot: string; sourceBranch: string; targetBranch: string; commits: string[] };
const offlineDetails = { statusPorcelain: '', unmergedFiles: [], diff: '', currentPatchMeta: '', currentPatch: '' };
const text = (result: GitCommandResult) => (result.stdout || '').trim();
const message = (result: GitCommandResult) => (result.stderr || result.message || '').trim();
const retry = (attempt: number) => delay(Math.min(5000 * attempt, 60000), undefined, { ref: false });
const failedMove = { moved: 0, remaining: 1, destination: null };
export const normalizeIntegrateBranch = binding<Contract['normalizeIntegrateBranch']>('git.integrateBranch');
const normalize = binding<(input: IntegratePlanInput, path: Dependencies['normalizePath'], commits: boolean) => Plan>('git.integratePlan');
const conflict = binding<(entry: IntegrateCheckout, details: IntegrateConflictDetails, reason?: Conflict['reason']) => Conflict>('git.integrateConflict');
const finished = binding<(outcome: Outcome, removed: boolean, moved: number, left: IntegrateSessionsMove, late: IntegrateSessionsMove) =>
  { success: boolean; kind: 'success' | 'aborted' | 'kept'; moved: number; kept: boolean; sessionsMoved: number; sessionsDirectory: string | null }>('git.integrateFinish');
const remember = binding<(map: Map<string, Set<string> | null>, key: string, rows: IntegrateCheckout[]) => boolean>('git.integrateOffline');

export function createIntegration({ runGit, runGitOrThrow, publisher, checkouts, readDetails, normalizePath }: Dependencies) {
  const missed = new Map<string, Set<string> | null>();
  const resuming = new Set<string>();
  const describe = async (entry: IntegrateCheckout, reason?: Conflict['reason']) =>
    conflict(entry, entry.unreachable ? offlineDetails : await readDetails(entry.path), reason);
  async function exclusive<T>(directory: string, action: () => Promise<T>) {
    const file = join(await checkouts.readCommonDirectory(directory), 'openchamber-integrate.lock');
    try { return await withSourceControlFileLock(file, action); }
    catch (error) {
      if (hasSourceControlErrorCode(error) && error.code === 'SOURCE_CONTROL_LOCK_BUSY') return { kind: 'busy' as const };
      throw error;
    }
  }
  async function current<T>(input: IntegrateStateInput, action: (entry: IntegrateCheckout) => Promise<T>) {
    const root = normalizePath(input.repoRoot, 'repoRoot');
    const path = normalizePath(input.tempWorktreePath, 'tempWorktreePath');
    return exclusive(root, async () => {
      const entry = await checkouts.findConflict(root, path);
      if (!entry) return { kind: 'gone' as const };
      if (entry.unreachable) throw directoryUnreachableError(entry.path);
      return input.revision === entry.record.revision ? action(entry) : describe(entry, 'changed');
    });
  }
  const unmerged = async (path: string) => !!text(await runGit(path, ['diff', '--name-only', '--diff-filter=U']));
  const statusArgs = ['status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none'];
  async function integrateWorktreeCommits(input: IntegratePlanInput = {}) {
    const plan = normalize(input, normalizePath, true);
    const { repoRoot, sourceBranch, targetBranch, commits } = plan;
    if (!commits.length) return { kind: 'noop' as const, reason: 'No commits to move' };
    return exclusive(repoRoot, async () => {
      const existing = (await checkouts.listConflicts(repoRoot)).find(({ record }) =>
        record.sourceBranch === sourceBranch && record.targetBranch === targetBranch);
      if (existing) return describe(existing, 'alreadyOpen');
      await publisher.findBranchCheckout(repoRoot, targetBranch);
      const targetSha = await publisher.readBranchTip(repoRoot, targetBranch);
      const tmpDir = await checkouts.create(repoRoot, targetSha);
      try {
        await publisher.fastForwardToUpstream(tmpDir, targetBranch);
        const pickBase = await publisher.readHead(tmpDir);
        if (text(await runGit(tmpDir, ['status', '--porcelain']))) throw new Error('Target branch has local changes; abort integration and retry');
        for (const [index, currentCommit] of commits.entries()) {
          const pick = await runGit(tmpDir, ['cherry-pick', currentCommit]);
          if (pick.success) continue;
          if (!await unmerged(tmpDir)) throw new Error(message(pick) || 'Cherry-pick failed');
          await checkouts.saveConflict(tmpDir, { ...plan, targetSha, pickBase, skippedCommits: [],
            remainingCommits: commits.slice(index), currentCommit }, 1);
          const entry = await checkouts.findConflict(repoRoot, tmpDir);
          if (!entry) throw new Error('Failed to record the conflict');
          return describe(entry);
        }
        await publisher.publish({ repoRoot, targetBranch, targetSha, tmpDir, result: await publisher.readHead(tmpDir) });
        await checkouts.remove(repoRoot, tmpDir);
        return { kind: 'success' as const, moved: commits.length };
      } catch (error) {
        await checkouts.remove(repoRoot, tmpDir);
        throw error;
      }
    });
  }
  async function destination(directory: string, relative: string) {
    await assertRepositoryReachable(directory);
    const registered = await listIntegrateProjects();
    const exact = registered.find(path => resolve(path) === resolve(directory));
    if (exact) return exact;
    const common = await checkouts.readCommonDirectory(directory);
    const root = await realpathOf(directory);
    const known = [root, resolve(directory), ...await listRecordedWorktrees(common)];
    const candidates = [];
    for (const project of registered) {
      const state = await directoryReachability.check(project);
      if (state === 'unreachable' && known.some(path => isInsideOrSameDirectory(path, resolve(project)))) {
        candidates.push({ project, real: resolve(project), offline: true });
      } else if (state === 'available' && await belongsToRepository(project, common)) {
        candidates.push({ project, real: await realpathOf(project), offline: false });
      }
    }
    const targets = [join(root, relative), resolve(directory, relative)];
    const found = candidates.find(row => row.real === root) ?? candidates
      .filter(row => targets.some(path => isInsideOrSameDirectory(row.real, path)))
      .sort((a, b) => b.real.length - a.real.length)[0] ?? candidates[0];
    if (found?.offline) throw directoryUnreachableError(found.project);
    return found?.project ?? directory;
  }
  async function unanswered(directory: string, result: GitCommandResult): Promise<never> {
    await assertRepositoryReachable(directory);
    throw new Error(message(result) || 'Git did not answer');
  }
  async function landed(directory: string, sha: string, branch: string) {
    const ref = `refs/heads/${branch}`;
    const result = await runGit(directory, ['merge-base', '--is-ancestor', sha, ref]);
    if (result.success || result.exitCode === 1) return result.success;
    if ((await runGit(directory, ['show-ref', '--verify', '--quiet', ref])).exitCode !== 1) return unanswered(directory, result);
    await assertRepositoryReachable(directory);
    return false;
  }
  async function published(directory: string, branch: string) {
    const status = await runGit(directory, [...statusArgs]);
    if (!status.success) return unanswered(directory, status);
    return !text(status) && await landed(directory, 'HEAD', branch);
  }
  async function sweep(root: string, move: () => Promise<IntegrateSessionsMove>) {
    for (let attempt = 1; ; attempt++) {
      await retry(attempt);
      const result = await move().catch(() => null);
      if (result?.remaining === 0 || await directoryReachability.check(root) === 'missing') return;
    }
  }
  async function leave(entry: IntegrateCheckout, outcome: Outcome, moved: number) {
    const { path, record: { repoRoot, targetBranch } } = entry;
    const roots = [...new Set([path, await realpathOf(path).catch(() => path)])];
    const relocate = (present: string[]) => moveSessionsOut(roots, sub => destination(repoRoot, sub), async () => {
      for (const dir of present) await assertRepositoryReachable(dir);
    });
    let done = false;
    try {
      const left = await relocate([path, repoRoot]).catch(error => {
        if (hasSourceControlErrorCode(error) && error.code === DIRECTORY_UNREACHABLE) throw error;
        console.warn(`Sessions are still in the temporary checkout ${path}:`, error?.message ?? 'they did not stop or move in time');
        return failedMove;
      });
      if (left.remaining) return describe(entry, 'sessionsHeld');
      if (outcome === 'aborted') await runGit(path, ['cherry-pick', '--abort']);
      const removed = outcome === 'published' && !await published(path, targetBranch)
        ? await checkouts.release(repoRoot, path) : await checkouts.remove(repoRoot, path);
      if (!removed && await checkouts.findConflict(repoRoot, path)) throw directoryUnreachableError(repoRoot);
      const again = () => relocate([repoRoot]);
      const late = removed ? await again().catch(() => failedMove) : left;
      if (late.remaining) void sweep(repoRoot, again);
      done = true;
      return finished(outcome, removed, moved, left, late);
    } finally { if (!done) resumeFinishing(repoRoot); }
  }
  async function save(entry: IntegrateCheckout, fields: IntegrateConflictFields): Promise<IntegrateCheckout> {
    const revision = entry.record.revision + 1;
    await checkouts.saveConflict(entry.path, fields, revision);
    return { path: entry.path, record: { version: 1, phase: 'conflict', revision, ...fields } };
  }
  function finish(entry: IntegrateCheckout, outcome: Finish['outcome'], moved: number, result?: string) {
    const { version: _version, phase: _phase, revision: _revision, ...fields } = entry.record;
    return save(entry, { ...fields, message: undefined, finish: { outcome, moved, result } });
  }
  async function settle(entry: IntegrateCheckout, { outcome, moved, result }: Finish) {
    if (outcome !== 'publishing') return leave(entry, outcome, moved);
    const { version: _version, phase: _phase, revision: _revision, finish: _pending, ...fields } = entry.record;
    if (result && await landed(fields.repoRoot, result, fields.targetBranch)) {
      return leave(await finish(entry, 'published', moved), 'published', moved);
    }
    return describe(await save(entry, fields), 'changed');
  }
  async function recover(directory: string) {
    for (let attempt = 0; ; attempt++) {
      if (attempt) await retry(attempt);
      const entries = await checkouts.listConflicts(directory).catch(() => null);
      if (!entries) {
        if (await directoryReachability.check(directory) === 'missing') return;
        try {
          await assertRepositoryReachable(directory);
          if (!(await runGit(directory, ['rev-parse', '--git-dir'])).success) return;
        } catch { continue; }
        continue;
      }
      const pending = entries.filter(row => row.record.finish);
      if (!pending.length) return;
      for (const { path, unreachable } of pending) {
        if (unreachable) continue;
        await exclusive(directory, async () => {
          const entry = await checkouts.findConflict(directory, path);
          if (entry?.record.finish && !entry.unreachable) await settle(entry, entry.record.finish);
        }).catch(error => console.warn(`Failed to finish the integration in ${path}:`, error instanceof Error ? error.message : error));
      }
    }
  }
  function resumeFinishing(directory: string) {
    const key = resolve(directory);
    if (resuming.has(key)) return;
    resuming.add(key);
    void recover(directory).finally(() => resuming.delete(key)).catch(error =>
      console.warn('Failed to finish an integration:', error instanceof Error ? error.message : error));
  }
  async function resume(entry: IntegrateCheckout) {
    const { path: tmpDir, record } = entry;
    if (record.finish) return settle(entry, record.finish);
    const { repoRoot, sourceBranch, targetBranch, targetSha, pickBase, commits } = record;
    const skippedCommits = [...record.skippedCommits];
    const head = async () => text(await runGit(tmpDir, ['rev-parse', '--verify', '--quiet', 'CHERRY_PICK_HEAD']));
    let latest = entry;
    async function stop(remainingCommits: string[], message?: string) {
      const currentCommit = await head() || record.currentCommit;
      return describe(await save(latest, { repoRoot, sourceBranch, targetBranch, targetSha, pickBase,
        commits, skippedCommits, remainingCommits, message, currentCommit }));
    }
    async function pick(arg: string) {
      const result = await runGit(tmpDir, ['cherry-pick', arg]);
      if (result.success) return result;
      const sha = await head();
      if (!sha) return result;
      const status = await runGit(tmpDir, ['status', '--porcelain']);
      if (!status.success || text(status)) return result;
      const skipped = await runGit(tmpDir, ['cherry-pick', '--skip']);
      if (skipped.success) skippedCommits.push(sha);
      return skipped;
    }
    const failed = async (remaining: string[], result: GitCommandResult, hint?: string) =>
      stop(remaining, await unmerged(tmpDir) ? hint : message(result) || 'Cherry-pick failed');
    if (await head()) {
      const result = await pick('--continue');
      if (!result.success) return failed(record.remainingCommits, result);
    }
    let remaining: string[] = [];
    try {
      remaining = await findUnpickedCommits(runGit, { directory: tmpDir, base: pickBase,
        commits: commits.filter(sha => !skippedCommits.includes(sha)) });
      while (remaining.length) {
        const sha = remaining[0] ?? '';
        const result = await pick(sha);
        if (!result.success) return failed(remaining, result, commits.indexOf(sha) <= commits.indexOf(record.currentCommit)
          ? `Commit ${sha.slice(0, 7)} was aborted or skipped outside OpenChamber and is missing from the result, so it was picked again. Resolve it and continue. To leave it out, resolve to the version ${targetBranch} already has.` : undefined);
        remaining.shift();
      }
      const status = await runGitOrThrow(tmpDir, [...statusArgs], 'Failed to read the temporary checkout');
      if (text(status)) throw new Error(`The temporary checkout at ${tmpDir} has uncommitted changes. Commit or remove them, then continue.`);
      const result = await publisher.readHead(tmpDir);
      if (await publisher.readBranchTip(repoRoot, targetBranch) !== result) {
        latest = await finish(entry, 'publishing', commits.length - skippedCommits.length, result);
        await publisher.publish({ repoRoot, targetBranch, targetSha, tmpDir, result });
      }
    } catch (error) {
      const result = latest.record.finish?.result;
      if (result === undefined || !await landed(repoRoot, result, targetBranch).catch(cause => {
        resumeFinishing(repoRoot);
        throw cause;
      })) return stop(remaining, error instanceof Error ? error.message : String(error));
    }
    const moved = commits.length - skippedCommits.length;
    return leave(await finish(latest, 'published', moved), 'published', moved);
  }
  onIntegrateSessionsReady(resumeFinishing);
  return {
    integrateWorktreeCommits,
    abortIntegrate: (input: IntegrateStateInput = {}) => current(input, async entry => entry.record.finish
      ? settle(entry, entry.record.finish) : leave(await finish(entry, 'aborted', 0), 'aborted', 0)),
    continueIntegrate: (input: IntegrateStateInput = {}) => current(input, resume),
    resumeFinishing,
    async listIntegrateConflicts(directory: unknown) {
      const target = normalizePath(directory, 'directory');
      const key = resolve(target);
      const entries = await checkouts.listConflicts(target).catch(error => { missed.set(key, null); throw error; });
      remember(missed, key, entries);
      if (entries.some(entry => entry.record.finish)) resumeFinishing(target);
      return Promise.all(entries.map(entry => describe(entry)));
    },
    async takeMissedRead(directory: string) {
      const key = resolve(directory);
      if (!missed.has(key)) return false;
      const rows = await checkouts.listConflicts(directory).catch(() => null);
      return !!rows && missed.has(key) && remember(missed, key, rows);
    },
  };
}
