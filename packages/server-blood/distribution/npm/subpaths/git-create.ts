import { mkdir, rmdir, stat } from 'node:fs/promises';
import { binding } from './native.js';
import { attachWorktree } from './git-attach.js';
import { setupWorktree, type Setup } from './git-setup.js';
import { cleanBranchName } from './lib/git/existing-branch-refs.js';
import { normalizeGitOutputPath } from './lib/git/output-path.js';
import { isInsideOrSameDirectory } from './lib/git/repository-paths.js';
import { RESOLVED_WORKTREE_START_COMMIT } from './lib/git/service-contracts.js';
import type { WorktreeCreateInput as Request, WorktreeCreateResult as Result } from './lib/git/service-contracts.js';
import { createWorktreeResume } from './lib/git/worktree-resume.js';
import { isRecord } from './lib/shared/guards.js';
type API = typeof import('../contracts/lib/git/service.js');
const preflight = binding<(validation: Awaited<ReturnType<API['validateWorktreeCreate']>>, name: string) => void>('git.worktreePreflight');
function fetchFailure<E>(error: E): Pick<Result, 'sourceFetchFailed' | 'sourceFetchReason'> {
  const reason = error instanceof Error ? error.message : String(error);
  const access = isRecord(error) && (error.reason === 'needs-attention' || error.code === 'AUTHENTICATION_REQUIRED')
    || /authentication failed|could not read username|permission denied/i.test(reason);
  return access ? { sourceFetchFailed: true, sourceFetchReason: 'access' } : { sourceFetchFailed: true };
}
export function createWorktreeOperation(deps: Setup): API['createWorktree'] {
  const { project, bootstrap, runGitCommand: run, runChecked, getStatus } = deps;
  const setup = setupWorktree(deps);
  const attach = attachWorktree(deps, setup);
  const { resumeFailedChangeRequestWorktree } = createWorktreeResume({
    ...project.remotes, runGitCommand: run, runGitCommandOrThrow: (cwd, args, fallback) => runChecked(cwd, args, fallback || 'Git command failed'),
    findBranchInUse: async (root, branch) => await project.inUse(root, branch) ?? null,
    async readFailedWorktreeSetup(root, directory, bootstrapStore) {
      if (await bootstrap.canonical(root) === await bootstrap.canonical(directory) || await bootstrap.busy(directory)) return null;
      const current = await bootstrap.operations.getWorktreeBootstrapStatus(directory, { bootstrapStore, recover: false });
      return current.status === 'failed' ? current : null;
    },
    normalizeGitOutputPath, startWorktreeBootstrap: setup.start, checkPathExists: path => stat(path).then(() => true, () => false),
  });
  const ancestor = async (root: string, a: string, b: string) => (await run(root, ['merge-base', '--is-ancestor', a, b])).success;
  async function prepareBranch(root: string, request: Request) {
    const input = project.normalize(request);
    if (input.mode !== 'existing' || !request.changeRequestTransfer || !input.expectedRevision) return null;
    const ref = await project.remote(root, input.existingBranch);
    const branch = cleanBranchName(input.branchName || ref?.branch || '');
    if (!ref || !branch) return null;
    const read = async (name: string) => {
      const value = await run(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}^{commit}`]);
      return value.success ? value.stdout.trim() : '';
    };
    const tip = await read(branch);
    if (!tip || await project.inUse(root, branch)) return null;
    if (await ancestor(root, tip, input.expectedRevision)) return { branch, tip, backupBranch: null };
    const backupBranch = `${branch}-backup-${tip.slice(0, 7)}`;
    const saved = await read(backupBranch);
    if (saved && saved !== tip) throw new Error(`Branch ${branch} has commits the change request no longer has, and ${backupBranch} already exists`);
    if (!saved) await runChecked(root, ['branch', '--no-track', backupBranch, tip], `Failed to keep ${branch} as ${backupBranch}`);
    return { branch, tip, backupBranch };
  }
  async function fetch(root: string, remote: string, branch: string) {
    const ref = `${remote}/${branch}`;
    const result = await run(root, ['fetch', '--', remote, `+refs/heads/${branch}:refs/remotes/${ref}`], { network: true, timeoutMs: 30000 });
    if (result.timedOut) throw new Error(`Fetching ${ref} did not finish within 30 seconds`);
    if (!result.success) throw new Error(result.message || `Failed to fetch ${ref}`);
  }
  async function prepare(root: string, input: Request): Promise<{ input: Request; warning?: Pick<Result, 'sourceFetchFailed' | 'sourceFetchReason'> }> {
    if (input.mode === 'existing' || input[RESOLVED_WORKTREE_START_COMMIT]) return { input };
    const { startRef } = project.normalize(input);
    const ref = await project.remote(root, startRef);
    if (!ref) {
      if (startRef === 'HEAD') return { input };
      const local = `refs/heads/${startRef.replace(/^refs\/heads\//, '')}`;
      const result = await run(root, ['for-each-ref', '--format=%(refname)%00%(upstream)%00%(upstream:remotename)%00%(upstream:remoteref)', local]);
      const line = result.success && result.stdout.split('\n').find(row => row.startsWith(`${local}\0`));
      if (!line) return { input };
      const [, tracking, remote, remoteRef] = line.split('\0');
      const branch = remoteRef?.replace(/^refs\/heads\//, '');
      if (!branch || !remote || tracking !== `refs/remotes/${remote}/${branch}` || !await ancestor(root, local, tracking)) return { input };
      try { await fetch(root, remote, branch); }
      catch (error) { return { input, warning: fetchFailure(error) }; }
      return await ancestor(root, local, tracking) ? { input: { ...input, startRef: `remotes/${remote}/${branch}` } } : { input };
    }
    const status = await getStatus(root, { mode: 'light' }).catch(() => null);
    const tracking = status?.tracking && await project.remote(root, status.tracking);
    try { await fetch(root, ref.remote, ref.branch); }
    catch (error) {
      if (status?.current && status.ahead === 0 && tracking && tracking.fullRef === ref.fullRef) {
        return { input: { ...input, startRef: status.current }, warning: fetchFailure(error) };
      }
      if (!(await run(root, ['show-ref', '--verify', '--quiet', ref.fullRef])).success) throw error;
      console.warn(`Worktree create: failed to refresh ${ref.remoteRef}, proceeding with the existing remote-tracking ref`);
    }
    return { input };
  }
  return async (directory, request = {}, options = {}) => {
    const context = await project.context(directory);
    const root = context.primaryWorktree;
    const resumed = await resumeFailedChangeRequestWorktree(context, request, options);
    if (resumed) return resumed;
    const { mode, fork, ensureRemoteName: name, ensureRemoteUrl: url } = project.normalize(request);
    if (request.returnAfterDirectoryCreated === true || fork) preflight(await project.validateWorktreeCreate(directory, request), name);
    if (mode === 'new' && name && url) await project.remotes.ensureRemoteWithUrl(root, name, url);
    const { input, warning } = await prepare(root, request);
    const reuse = await prepareBranch(root, input);
    const settings = reuse ? { ...options, changeRequestLocalBranch: reuse } : options;
    const candidate = await project.candidate(context, input);
    const path = candidate.directory;
    let result: Result;
    if (input.returnAfterDirectoryCreated === true && !fork && !input.createCommand?.trim()) {
      await mkdir(path);
      const initial = await setup.pending(path, options.bootstrapStore);
      const branch = mode === 'new' ? candidate.branch : cleanBranchName((input.branchName || input.existingBranch || candidate.branch).trim());
      if (initial.status === 'pending') {
        const job = attach(context, candidate, input, settings).then(() => undefined, async error => {
          const failure = await setup.failed(path, options.bootstrapStore, error, true);
          const attached = await run(path, ['rev-parse', '--is-inside-work-tree']).catch(() => null);
          if (path !== context.worktreeRoot && isInsideOrSameDirectory(context.worktreeRoot, path) && !(attached?.success && attached.stdout.trim() === 'true')) {
            const key = await bootstrap.canonical(path);
            const removed = await rmdir(path).then(() => true, cause => cause?.code === 'ENOENT');
            const current = bootstrap.states.get(key);
            if (removed && current?.status === 'failed') {
              bootstrap.rollback.add(current);
              await options.bootstrapStore?.remove(key, { ifMissingFailed: true }).catch(reason => console.warn('Failed to release the bootstrap record of a rolled-back worktree:', reason));
            } else if (removed && failure) {
              bootstrap.rollback.add(failure);
              await options.bootstrapStore?.remove(key, { ifMissingFailed: true }).catch(reason => console.warn('Failed to release the bootstrap record of a rolled-back worktree:', reason));
            }
          }
          console.warn('Background worktree creation failed:', error instanceof Error ? error.message : String(error));
        });
        bootstrap.track(path, null, job);
      }
      result = { head: '', name: candidate.name, branch, path, directoryCreated: true, bootstrapStatus: initial };
    } else result = await attach(context, candidate, input, settings);
    if (reuse?.backupBranch) result.branchBackup = reuse.backupBranch;
    return warning ? { ...result, ...warning } : result;
  };
}
