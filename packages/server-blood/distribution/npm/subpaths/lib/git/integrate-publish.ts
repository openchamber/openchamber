import { binding } from '../../native.js';
import type { GitCommandResult, WorktreeEntry } from './service-contracts.js';
type Factory = typeof import('../../../contracts/lib/git/integrate-publish.js').createIntegratePublisher;
const holderOf = binding<(branch: string, rows: WorktreeEntry[]) => string | null>('git.integrateCheckout');
const reason = (result: GitCommandResult) => (result.stderr || result.message || '').trim();
export function createIntegratePublisher({ runGit, listWorktrees, pathExists }: Parameters<Factory>[0]) {
  async function revision(cwd: string, ref: string, failure: string) {
    const result = await runGit(cwd, ['rev-parse', '--verify', ref]);
    if (!result.success) throw new Error(result.message || failure);
    return result.stdout.trim();
  }
  const readHead = (path: string) => revision(path, 'HEAD', 'Failed to read the temporary checkout');
  const readBranchTip = (root: string, branch: string) => revision(root, `refs/heads/${branch}`, `Branch not found: ${branch}`);
  async function findBranchCheckout(root: string, branch: string) {
    const ref = await runGit(root, ['symbolic-ref', '--quiet', `refs/heads/${branch}`]);
    if (ref.success) {
      const target = ref.stdout.trim().replace(/^refs\/heads\//, '');
      throw new Error(`Branch ${branch} is an alias of ${target}. Choose that branch as the target.`);
    }
    const path = holderOf(branch, await listWorktrees(root));
    if (path && !await pathExists(path)) throw new Error(`Branch ${branch} is checked out at ${path}, but that folder is missing. Restore or remove that worktree and try again.`);
    return path;
  }
  async function fastForwardToUpstream(path: string, branch: string) {
    const tip = await runGit(path, ['rev-parse', '--verify', '--quiet', `${branch}@{upstream}`]);
    if (!tip.success) return;
    const result = await runGit(path, ['merge', '--ff-only', tip.stdout.trim()]);
    if (!result.success) throw new Error(reason(result) || 'Fast-forward failed');
  }
  const publish: ReturnType<Factory>['publish'] = async ({ repoRoot, targetBranch: branch, targetSha, tmpDir, result }) => {
    if (await readBranchTip(repoRoot, branch) !== targetSha) {
      throw new Error(`Branch ${branch} moved while its commits were being integrated, so nothing was published. The integrated commits are in ${tmpDir}. Abort and start again.`);
    }
    const path = await findBranchCheckout(repoRoot, branch);
    const status = (cwd: string) => runGit(cwd, ['status', '--porcelain']);
    const before = path ? await status(path) : null;
    const write = path
      ? await runGit(path, ['merge', '--ff-only', '--no-squash', '--no-autostash', '--no-overwrite-ignore', result])
      : await runGit(tmpDir, ['fetch', '--no-tags', '--no-prune', '.', `${result}:refs/heads/${branch}`]);
    if (await readBranchTip(repoRoot, branch) === result) return;
    const message = reason(write);
    if (!path) throw new Error(`Could not update ${branch}. ${message}`);
    if ((await status(path)).stdout === before?.stdout) {
      throw new Error(`Could not update ${branch} in its checkout at ${path}. Nothing there was changed. ${message}`);
    }
    throw new Error(`Updating ${branch} stopped partway: files in its checkout at ${path} changed but the branch did not move. Try again to finish. ${message}`);
  };
  return { readHead, readBranchTip, findBranchCheckout, fastForwardToUpstream, publish };
}
