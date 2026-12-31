import { isAbsolute, resolve } from 'node:path';
import type { SimpleGit } from 'simple-git';
import { binding } from '../../native.js';
import { normalizeGitOutputPath } from './output-path.js';
import type { GitCommandResult } from './service-contracts.js';
import type { StatusLayout } from '../../../contracts/lib/git/status-layout.js';

export type { StatusLayout };
type Run = (args: string[]) => Promise<GitCommandResult>;
type Status = Awaited<ReturnType<typeof import('../../../contracts/lib/git/status-layout.js').readPorcelainStatus>>;
const parse = binding<(raw: string) => Status>('git.porcelain');
const paths = ['MERGE_HEAD', 'MERGE_MSG', 'rebase-merge', 'rebase-apply'].flatMap(name => ['--git-path', name]);
const probe = ['rev-parse', '--git-dir', '--show-toplevel'];

export async function runRepositoryProbe(run: Run, withStatusLayout: boolean) {
  const basic = async () => ({ result: await run(probe), statusLayout: null });
  if (!withStatusLayout) return basic();
  const result = await run([...probe, '--path-format=absolute', ...paths, '--verify', '--quiet', 'HEAD']);
  const lines = result.stdout.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  const unborn = result.exitCode === 1;
  if ((unborn && lines.length === 6) || (result.exitCode === 0 && lines.length === 7)) {
    const raw = lines.slice(2, 6).map(line => normalizeGitOutputPath(line.trim()));
    if (raw.every(isAbsolute)) {
      return { result: { ...result, success: true }, statusLayout: {
        gitPaths: raw.map(path => resolve(path)), unborn, headCommit: unborn ? null : lines.at(-1)?.trim() || null,
      } };
    }
  }
  return result.stdout.trim() && !result.timedOut && !result.spawnFailed ? basic() : { result, statusLayout: null };
}
export async function readStatusLayoutSeparately(root: string, git: SimpleGit, readHead: () => Promise<GitCommandResult>): Promise<StatusLayout> {
  const [head, gitPaths] = await Promise.all([
    readHead(),
    git.raw(['rev-parse', ...paths]).then(raw => String(raw || '').split(/\r?\n/).slice(0, 4)
      .map(line => line.trim() ? resolve(root, normalizeGitOutputPath(line.trim())) : '')).catch(() => []),
  ]);
  return { gitPaths, unborn: head.exitCode === 1, headCommit: head.stdout.trim() || null };
}
export async function readPorcelainStatus(git: SimpleGit, args: string[] = []) {
  return parse(await git.raw(['status', '--porcelain', '-b', '-u', '--null', ...args]));
}
export class NoWorkTreeError extends Error {
  readonly code = 'GIT_REPOSITORY_UNREADABLE';
  constructor() {
    super('This folder is a bare repository or a .git folder, so it has no working tree and no changes to show. Open one of its worktrees, or the folder that contains the repository.');
  }
}
export async function rejectNoWorkTree(run: Run, error: Error): Promise<never> {
  const result = await run(['rev-parse', '--is-inside-work-tree']);
  if (result.success && result.stdout.trim() === 'false') throw new NoWorkTreeError();
  throw error;
}
