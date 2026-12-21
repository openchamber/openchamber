import { z } from 'zod';

type RawGit = { raw: (args: string[]) => Promise<string> };

export const requestedRevertScopeSchema = z.enum(['all', 'working', 'unstaged']).catch('all');

type RequestedRevertScope = z.infer<typeof requestedRevertScopeSchema>;

export async function resolveRevertScope(git: RawGit, pathspec: string, filePath: string, requested: RequestedRevertScope): Promise<'all' | 'working'> {
  if (requested !== 'unstaged') return requested;
  let unmerged: string;
  try {
    unmerged = await git.raw(['ls-files', '--unmerged', '--', pathspec]);
  } catch (cause) {
    throw new Error(`Could not read the Git index for ${filePath}; nothing was reverted.`, { cause });
  }
  return unmerged.trim() ? 'all' : 'working';
}

export async function unstageForRevert(git: RawGit, pathspec: string): Promise<void> {
  try {
    await git.raw(['restore', '--staged', '--', pathspec]);
  } catch {
    await git.raw(['reset', 'HEAD', '--', pathspec]).catch(() => {});
  }
}
