import * as fs from 'fs';
import * as path from 'path';
import { literalPathspec } from '../../host-shared/lib/git/directory-entry.js';
import { readSubmoduleState, resolveGitPathTarget, type GitPathUnavailable, type GitRunner, type GitSubmoduleState } from './gitPathDiff';

export async function getGitDiff(
  run: GitRunner,
  directory: string,
  filePath: string,
  staged = false,
  contextLines?: number
): Promise<{ kind: 'diff'; diff: string; submodule: GitSubmoduleState | null } | GitPathUnavailable> {
  const target = await resolveGitPathTarget(run, directory, filePath);
  if (target.kind === 'unavailable') return target;

  const args = ['diff'];
  if (staged) args.push('--cached');
  if (typeof contextLines === 'number') args.push(`-U${contextLines}`);
  args.push('--', literalPathspec(target.repoPath));

  const result = await run(args, directory);
  if (result.exitCode !== 0) {
    throw new Error(result.stderr.trim() || 'Failed to get Git diff');
  }
  const submodule = target.kind === 'submodule' ? await readSubmoduleState(run, directory, target) : null;
  return { kind: 'diff', diff: result.stdout, submodule };
}

export async function revertGitFile(
  run: GitRunner,
  directory: string,
  filePath: string,
  options: { scope?: 'all' | 'working' } = {},
): Promise<void> {
  const scope = options.scope === 'working' ? 'working' : 'all';
  const tracked = await run(['ls-files', '--error-unmatch', '--', literalPathspec(filePath)], directory);
  if (tracked.exitCode !== 0) {
    const clean = await run(['clean', '-f', '-d', '--', literalPathspec(filePath)], directory);
    if (clean.exitCode !== 0) {
      const root = path.resolve(directory);
      const target = path.resolve(directory, filePath);
      if (target !== root && !target.startsWith(root + path.sep)) {
        throw new Error(`Path is outside repository: ${filePath}`);
      }
      await fs.promises.rm(target, { recursive: true, force: true });
    }
    return;
  }

  if (scope === 'all') {
    const unstage = await run(['restore', '--staged', '--', literalPathspec(filePath)], directory);
    if (unstage.exitCode !== 0) {
      await run(['reset', 'HEAD', '--', literalPathspec(filePath)], directory);
    }
  }

  const restore = await run(['restore', '--', literalPathspec(filePath)], directory);
  if (restore.exitCode === 0) {
    return;
  }

  const fallback = await run(['checkout', '--', literalPathspec(filePath)], directory);
  if (fallback.exitCode !== 0) {
    throw new Error(fallback.stderr || restore.stderr || 'Failed to revert git file');
  }
}

export async function stageGitFiles(run: GitRunner, directory: string, filePaths: string[]): Promise<void> {
  const paths = filePaths.filter(Boolean);

  if (paths.length === 0) {
    throw new Error('path is required');
  }
  const result = await run(['add', '--', ...paths.map(literalPathspec)], directory);
  if (result.exitCode === 0) {
    return;
  }

  const isPathspecError =
    /pathspec/.test(result.stderr) && /did not match any files/.test(result.stderr);
  if (!isPathspecError) {
    throw new Error(result.stderr || 'Failed to stage git file');
  }

  for (const filePath of paths) {
    const perPath = await run(['add', '--', literalPathspec(filePath)], directory);
    if (perPath.exitCode === 0) {
      continue;
    }
    const perPathIsPathspecError =
      /pathspec/.test(perPath.stderr) && /did not match any files/.test(perPath.stderr);
    if (!perPathIsPathspecError) {
      throw new Error(perPath.stderr || 'Failed to stage git file');
    }
  }
}

export async function unstageGitFiles(run: GitRunner, directory: string, filePaths: string[]): Promise<void> {
  const paths = filePaths.filter(Boolean);

  if (paths.length === 0) {
    throw new Error('path is required');
  }
  const result = await run(['restore', '--staged', '--', ...paths.map(literalPathspec)], directory);
  if (result.exitCode === 0) {
    return;
  }
  const fallback = await run(['reset', 'HEAD', '--', ...paths.map(literalPathspec)], directory);
  if (fallback.exitCode !== 0) {
    throw new Error(fallback.stderr || result.stderr || 'Failed to unstage git file');
  }
}
