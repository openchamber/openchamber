import type { GitAPI, GitCheckoutTrustInspection } from '@/lib/api/types';
import { waitForWorktreeBootstrap } from '@/lib/worktrees/worktreeBootstrap';

export const settleContributorForkTrust = async (
  git: Pick<GitAPI, 'inspectCheckoutTrust' | 'decideCheckoutTrust'>,
  directory: string,
  isCurrentVisit: () => boolean,
  confirm: (actions: GitCheckoutTrustInspection['actions']) => Promise<boolean>,
): Promise<boolean> => {
  await waitForWorktreeBootstrap(directory);
  if (!isCurrentVisit()) return false;
  const trust = await git.inspectCheckoutTrust(directory);
  if (!isCurrentVisit()) return false;
  if (trust.actions.length > 0) {
    const run = await confirm(trust.actions);
    if (!isCurrentVisit()) return false;
    await git.decideCheckoutTrust(directory, trust.digest, run ? 'run' : 'skip');
  }
  return isCurrentVisit();
};
