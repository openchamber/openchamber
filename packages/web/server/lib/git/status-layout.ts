import path from 'node:path';
import type { FileStatusResult, SimpleGit } from 'simple-git';
import { normalizeGitOutputPath } from './output-path.js';
import type { GitCommandResult } from './service-contracts.js';

const PROBE_ARGS = ['rev-parse', '--git-dir', '--show-toplevel'];
const STATUS_GIT_PATHS = ['MERGE_HEAD', 'MERGE_MSG', 'rebase-merge', 'rebase-apply'];
const STATUS_GIT_PATH_ARGS = STATUS_GIT_PATHS.flatMap((name) => ['--git-path', name]);
const STATUS_LAYOUT_ARGS = ['--path-format=absolute', ...STATUS_GIT_PATH_ARGS, '--verify', '--quiet', 'HEAD'];

export type StatusLayout = { gitPaths: string[]; unborn: boolean; headCommit: string | null };

const readStatusLayout = (result: GitCommandResult): StatusLayout | null => {
  if (result.exitCode !== 0 && result.exitCode !== 1) return null;
  const lines = result.stdout.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  if (lines.length !== 2 + STATUS_GIT_PATHS.length + (result.exitCode === 0 ? 1 : 0)) return null;
  const gitPaths = lines.slice(2, 2 + STATUS_GIT_PATHS.length).map((line) => normalizeGitOutputPath(line.trim()));
  if (!gitPaths.every((gitPath) => path.isAbsolute(gitPath))) return null;
  return { gitPaths: gitPaths.map((gitPath) => path.resolve(gitPath)), unborn: result.exitCode === 1, headCommit: result.exitCode === 0 ? lines.at(-1)?.trim() || null : null };
};

export const runRepositoryProbe = async (run: (args: string[]) => Promise<GitCommandResult>, withStatusLayout: boolean) => {
  if (!withStatusLayout) return { result: await run(PROBE_ARGS), statusLayout: null };
  const result = await run([...PROBE_ARGS, ...STATUS_LAYOUT_ARGS]);
  const statusLayout = readStatusLayout(result);
  if (statusLayout) return { result: { ...result, success: true }, statusLayout };
  if (result.stdout.trim() && !result.timedOut && !result.spawnFailed) return { result: await run(PROBE_ARGS), statusLayout: null };
  return { result, statusLayout: null };
};

export const readStatusLayoutSeparately = async (repoRoot: string, git: SimpleGit, readHead: () => Promise<GitCommandResult>): Promise<StatusLayout> => {
  const [headProbe, gitPaths] = await Promise.all([
    readHead(),
    git
      .raw(['rev-parse', ...STATUS_GIT_PATH_ARGS])
      .then((value) => String(value || '').split(/\r?\n/).slice(0, STATUS_GIT_PATHS.length).map((line) => (
        line.trim() ? path.resolve(repoRoot, normalizeGitOutputPath(line.trim())) : ''
      )))
      .catch(() => []),
  ]);
  return { gitPaths, unborn: headProbe.exitCode === 1, headCommit: headProbe.stdout.trim() || null };
};

const CONFLICT_CODES = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);
const BRANCH_LINE = /^## (?:No commits yet on |Initial commit on )?([^ ]+?)(?:\.\.\.([^ ]+))?(?: |$)/;

export const readPorcelainStatus = async (git: SimpleGit, args: string[] = []) => {
  const [branchLine = '', ...records] = (await git.raw(['status', '--porcelain', '-b', '-u', '--null', ...args])).split('\0');
  const [, current = null, tracking = null] = BRANCH_LINE.exec(branchLine) ?? [];
  const files: FileStatusResult[] = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (!record) continue;
    const file: FileStatusResult = { path: record.slice(3), index: record.charAt(0), working_dir: record.charAt(1) };
    if (/[RC]/.test(record.slice(0, 2))) index += 1;
    if (record.slice(0, 2).includes('R')) file.from = records[index] ?? '';
    files.push(file);
  }
  const count = (pattern: RegExp) => Number(pattern.exec(branchLine)?.[1] ?? 0);
  const conflicted = files.filter((file) => CONFLICT_CODES.has(file.index + file.working_dir)).map((file) => file.path);
  return { current, tracking, ahead: count(/ahead (\d+)/), behind: count(/behind (\d+)/), files, conflicted };
};

export class NoWorkTreeError extends Error {
  readonly code = 'GIT_REPOSITORY_UNREADABLE';

  constructor() {
    super('This folder is a bare repository or a .git folder, so it has no working tree and no changes to show. Open one of its worktrees, or the folder that contains the repository.');
  }
}

export const rejectNoWorkTree = async (runGit: (args: string[]) => Promise<GitCommandResult>, error: Error): Promise<never> => {
  const probe = await runGit(['rev-parse', '--is-inside-work-tree']);
  if (probe.success && probe.stdout.trim() === 'false') throw new NoWorkTreeError();
  throw error;
};
