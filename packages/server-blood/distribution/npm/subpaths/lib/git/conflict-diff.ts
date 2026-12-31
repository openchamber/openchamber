import type { SimpleGit } from 'simple-git';
import { binding } from '../../native.js';
import { literalPathspec } from './directory-entry.js';

type Raw = Pick<SimpleGit, 'raw'>;
const combined = binding<(diff: string) => boolean>('git.conflict');
export async function readPathDiffShowingConflictAgainstHead(git: Raw, args: string[], paths: string[]) {
  const diff = await git.raw([...args, ...paths]);
  return paths.length && combined(diff) ? git.raw([...args.filter(arg => arg !== '--cached'), 'HEAD', ...paths]) : diff;
}
export async function assertPathHasNoMergeConflict(git: Raw, path: string) {
  const entries = await git.raw(['ls-files', '--unmerged', '--', literalPathspec(path)]);
  if (entries.trim()) throw new Error('Resolve the merge conflict in this file before staging, unstaging or reverting its hunks.');
}
