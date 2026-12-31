import { z } from 'zod';
type Contract = typeof import('../../../contracts/lib/git/revert-scope.js');
export const requestedRevertScopeSchema = z.enum(['all', 'working', 'unstaged']).catch('all');
export const resolveRevertScope: Contract['resolveRevertScope'] = async (git, pathspec, file, requested) => {
  if (requested !== 'unstaged') return requested;
  const entries = await git.raw(['ls-files', '--unmerged', '--', pathspec]).catch(cause => {
    throw new Error(`Could not read the Git index for ${file}; nothing was reverted.`, { cause });
  });
  return entries.trim() ? 'all' : 'working';
};
export const unstageForRevert: Contract['unstageForRevert'] = async (git, pathspec) => {
  try { await git.raw(['restore', '--staged', '--', pathspec]); }
  catch { await git.raw(['reset', 'HEAD', '--', pathspec]).catch(() => {}); }
};
