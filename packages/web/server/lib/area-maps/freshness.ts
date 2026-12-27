import { primaryWorktreeRootFromGitDir } from '../git/repository-root.js';
import { runGitCommand } from '../git/service.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { AreaMap } from './contracts.js';

const GIT_TIMEOUT_MS = 10_000;
const NOT_A_REPOSITORY = /not a git repository/i;

export type Freshness = { state: 'fresh' } | { state: 'changed'; files: string[] } | { state: 'unknown' };
export type RunGit = (directory: string, args: string[]) => Promise<{ success: boolean; stdout: string; message?: string | undefined }>;

const runGit: RunGit = async (directory, args) => {
  const { success, stdout, message } = await runGitCommand(directory, args, { timeoutMs: GIT_TIMEOUT_MS });
  return { success, stdout: String(stdout ?? ''), message };
};

export const covers = (path: string, changed: string) => changed === path || changed.startsWith(`${path.replace(/\/+$/, '')}/`);

export function createMapGit(run: RunGit = runGit) {
  const attempt = (directory: string, args: string[]) => run(directory, args).catch((error) => ({ success: false, stdout: '', message: String(error) }));

  const commitOf = async (directory: string, ref: string) => {
    const { success, stdout } = await attempt(directory, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]);
    return success ? stdout.trim() || null : null;
  };

  const freshness = async (directory: string, { commit, files }: Pick<AreaMap, 'commit' | 'files'>): Promise<Freshness> => {
    if (!commit) return { state: 'unknown' };
    if (!files.length) return { state: 'fresh' };
    const { success, stdout } = await attempt(directory, ['diff', '--name-only', '--no-renames', '-z', commit, 'HEAD', '--',
      ...files.map(({ path }) => `:(top,literal)${path}`)]);
    if (!success) return { state: 'unknown' };
    const changed = stdout.split('\0').map((file) => file.trim()).filter(Boolean);
    return changed.length ? { state: 'changed', files: changed } : { state: 'fresh' };
  };

  const locate = async (directory: string) => {
    const { success, stdout, message = '' } = await attempt(directory, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--absolute-git-dir', '--git-common-dir']);
    if (!success && NOT_A_REPOSITORY.test(message)) return { project: directory, root: directory, tracked: false };
    const [root, gitDir, commonDir] = stdout.split(/\r?\n/).map((entry) => entry.trim().replaceAll('\\', '/'));
    if (!success || !root || !gitDir || !commonDir) throw new OpenChamberControlError(`Git could not read ${directory}, so its area maps are unavailable. Try again`, 503);
    return { project: primaryWorktreeRootFromGitDir(gitDir) ?? (gitDir === commonDir ? root : commonDir), root, tracked: true };
  };

  const lists = async (root: string, path: string) => {
    const { success, stdout } = await attempt(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', `:(top,literal)${path}`]);
    if (!success) throw new OpenChamberControlError(`Git could not check ${path}. Nothing was saved, try again`, 503);
    return Boolean(stdout);
  };

  return {
    commitOf, freshness, locate, lists,
  };
}
