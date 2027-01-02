import fsp from 'node:fs/promises';
import { resolve } from 'node:path';
const wait = (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds));
import { binding } from './native.js';
import { normalizeGitOutputPath } from './lib/git/output-path.js';
import { acquireMissingWorktreeObjects, buildWorktreeNoNetworkEnv, WORKTREE_POPULATE_CONFIG_ARGS } from './lib/git/worktree-population-recovery.js';

type API = typeof import('../contracts/lib/git/service.js');
const filters = binding<(output: string) => string[]>('git.populationFilters');
export function failure(message?: string) {
  const reason = message?.trim() || 'Failed to populate worktree';
  return new Error(/file ?name too long/i.test(reason) ? [
    reason, "The worktree checkout path exceeds this system's path-length limit.",
    'OpenChamber enables Git `core.longpaths` for worktree population; if this still fails on Windows, enable OS long paths (LongPathsEnabled) or open the repository from a shorter absolute path.',
  ].join('\n') : reason);
}
async function identity(path: string) {
  try {
    const info = await fsp.stat(path);
    return `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}`;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}
export function population({ runGitCommand, buildGitEnv, ensureWorktreeLongpaths }: Pick<API,
  'runGitCommand' | 'buildGitEnv' | 'ensureWorktreeLongpaths'>): API['populateWorktreeWithLockRecovery'] {
  return async directory => {
    await ensureWorktreeLongpaths(directory);
    await acquireMissingWorktreeObjects(directory, { runGitCommand, buildGitEnv });
    const env = await buildWorktreeNoNetworkEnv(directory, buildGitEnv);
    const configured = await runGitCommand(directory, [...WORKTREE_POPULATE_CONFIG_ARGS,
      'config', '--includes', '--null', '--name-only', '--get-regexp', '^filter\\..*\\.(process|smudge|clean|required)$'], { env });
    if (!configured.success && configured.exitCode !== 1) throw new Error('Failed to inspect Git filters before populating worktree');
    const args = [...WORKTREE_POPULATE_CONFIG_ARGS, ...filters(configured.stdout), 'reset', '--hard'];
    const attempt = async () => {
      const result = await runGitCommand(directory, args, { env });
      if (result.success) return null;
      const text = [result.message, result.stderr, result.stdout].filter(Boolean).join('\n');
      if (!/index\.lock['"]?: File exists|another git process seems to be running/i.test(text)) throw failure(result.message);
      return result;
    };
    if (!await attempt()) return;
    await wait(250);
    if (!await attempt()) return;
    const result = await runGitCommand(directory, ['rev-parse', '--git-path', 'index.lock']);
    const raw = result.success && normalizeGitOutputPath(result.stdout.trim());
    const path = raw && resolve(directory, raw);
    const before = path && await identity(path);
    await wait(750);
    const locked = await attempt();
    if (!locked) return;
    if (!path || !before || await identity(path) !== before) throw failure(locked.message);
    await fsp.unlink(path).catch(error => { if (error?.code !== 'ENOENT') throw error; });
    const final = await attempt();
    if (final) throw failure(final.message);
  };
}
