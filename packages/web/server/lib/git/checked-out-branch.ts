import type { SimpleGit } from 'simple-git';

export class CheckedOutBranchChangedError extends Error {}

export async function pinCheckedOutBranch(git: SimpleGit, headRef: string) {
  const readHead = async () => {
    const commit = (await git.raw(['rev-parse', '--verify', 'HEAD'])).trim();
    const ref = (await git.raw(['symbolic-ref', '--quiet', 'HEAD'])).trim();
    return `${commit}\n${ref}`;
  };
  const startingHead = await readHead();
  const [headCommit = '', currentRef] = startingHead.split('\n');
  const requestedRef = (await git.raw(['rev-parse', '--verify', '--symbolic-full-name', '--end-of-options', headRef])).trim();
  if (requestedRef !== currentRef) {
    throw new Error('Working-tree comparisons require the checked-out branch. Refresh and try again.');
  }
  const assertUnchanged = async () => {
    if (await readHead() !== startingHead) {
      throw new CheckedOutBranchChangedError('The checked-out branch changed during comparison. Refresh and try again.');
    }
  };
  return { headCommit, assertUnchanged };
}
