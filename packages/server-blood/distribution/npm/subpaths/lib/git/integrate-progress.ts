import { binding } from '../../native.js';
import type { GitCommandResult } from './service-contracts.js';

type Run = (directory: string, args: string[]) => Promise<GitCommandResult>;
const remaining = binding<(commits: string[], planned: string, landed: string) => string[]>('git.unpicked');
export async function findUnpickedCommits(run: Run, { directory, commits, base }: {
  directory: string; commits: string[]; base: string;
}) {
  if (!commits.length) return [];
  const log = async (...refs: string[]) => {
    const result = await run(directory, ['log', '--no-show-signature', '--format=%H%x00%an%x00%ae%x00%at%x00%s', ...refs, '--']);
    if (!result.success) throw new Error(result.message || 'Failed to read the integrated commits');
    return result.stdout;
  };
  return remaining(commits, await log('--no-walk=unsorted', ...commits), await log(`${base}..HEAD`));
}
