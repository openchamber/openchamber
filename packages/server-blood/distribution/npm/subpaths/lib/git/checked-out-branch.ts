import type { SimpleGit } from 'simple-git';

export class CheckedOutBranchChangedError extends Error {}

export async function pinCheckedOutBranch(git: SimpleGit, headRef: string) {
  const snapshot = async () => {
    const sha = await git.raw(['rev-parse', '--verify', 'HEAD']);
    const branch = await git.raw(['symbolic-ref', '--quiet', 'HEAD']);
    return { sha: sha.trim(), branch: branch.trim() };
  };
  const initial = await snapshot();
  const requested = await git.raw(['rev-parse', '--verify', '--symbolic-full-name', '--end-of-options', headRef]);
  if (initial.branch !== requested.trim()) {
    throw new Error('Working-tree comparisons require the checked-out branch. Refresh and try again.');
  }
  const assertUnchanged = async () => {
    const current = await snapshot();
    if (initial.sha !== current.sha || initial.branch !== current.branch) {
      throw new CheckedOutBranchChangedError('The checked-out branch changed during comparison. Refresh and try again.');
    }
  };
  return { headCommit: initial.sha, assertUnchanged };
}
