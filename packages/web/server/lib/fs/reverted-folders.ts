import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
import type { Stats } from 'node:fs';
import { z } from 'zod';

export type UntrackedFolders = { untracked: string[]; ignored: string[] };

type FolderPathDeps = {
  fsPromises: Pick<typeof nodeFsPromises, 'lstat' | 'readdir' | 'realpath' | 'rmdir'>;
  path: Pick<typeof nodePath, 'dirname' | 'join' | 'relative' | 'resolve' | 'isAbsolute' | 'sep'>;
};

type FolderDeps = FolderPathDeps & {
  listUntrackedFolders: (directory: string) => Promise<UntrackedFolders>;
};

type Turn = { since: number; until: number };

export type RevertedFoldersInput = {
  directory: string;
  files: readonly string[];
  turns: readonly { since: number; until: number | null }[];
};

export const revertRestorePathsSchema = z.object({ files: z.array(z.string()) });

export const revertedFoldersBodySchema = revertRestorePathsSchema.extend({
  turns: z.array(z.object({ since: z.number().finite(), until: z.number().finite().nullable() })).min(1),
});

const ENTRY_BUDGET = 100_000;
const LIST_UNTRACKED = ['ls-files', '--others', '--exclude-standard', '--directory', '-z'];

const foldersIn = (listing: string) => listing.split('\0').filter((entry) => entry.endsWith('/')).map((entry) => entry.slice(0, -1));

export const readUntrackedFolders = async (readGit: (args: string[]) => Promise<string | null>): Promise<UntrackedFolders> => {
  const [untracked, ignored] = await Promise.all([readGit(LIST_UNTRACKED), readGit([...LIST_UNTRACKED, '--ignored'])]);
  if (untracked === null || ignored === null) console.warn('[reverted-folders] git could not list untracked folders; only the emptied parents of deleted files are removed');
  return { untracked: foldersIn(untracked ?? ''), ignored: foldersIn(ignored ?? '') };
};

const isStrictlyInside = (candidate: string, root: string, path: FolderDeps['path']) => {
  const relative = path.relative(root, candidate);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

const reportsCreationTimes = (stats: Stats) => stats.birthtimeMs > 0 && stats.birthtimeMs !== stats.ctimeMs;

const createdWithin = (stats: Stats, turns: readonly Turn[]) => turns.some(({ since, until }) => stats.birthtimeMs >= since && stats.birthtimeMs <= until);

const isMissing = (error: unknown) => error instanceof Error && 'code' in error
  && (error.code === 'ENOENT' || error.code === 'ENOTDIR');

const findRepositoryRoot = async (directory: string, { fsPromises, path }: FolderPathDeps) => {
  let current = directory;
  for (;;) {
    try {
      await fsPromises.lstat(path.join(current, '.git'));
      return current;
    } catch (error) {
      if (!isMissing(error)) throw error;
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
};

// OpenCode can replace a directory with a snapshot file or recursively delete a
// path missing from the snapshot. Both operations need the same filesystem check.
export async function checkRevertRestorePaths(directory: string, files: readonly string[], deps: FolderPathDeps): Promise<{ collision: string | null; paths: string[] }> {
  const { fsPromises, path } = deps;
  const root = await findRepositoryRoot(directory, deps);
  if (!root) throw new Error('Could not resolve the Git worktree for revert');
  const paths: string[] = [];
  for (const file of files) {
    const target = path.resolve(root, file);
    if (!isStrictlyInside(target, root, path)) throw new Error('Revert path is outside the Git worktree');
    // Compare across session directories, including on case-insensitive filesystems.
    paths.push(target.split(path.sep).join('/').normalize('NFC').toLowerCase());
    try {
      const parent = path.dirname(target);
      if (await fsPromises.realpath(parent) !== parent) return { collision: file, paths: [] };
      if ((await fsPromises.lstat(target)).isDirectory() && (await fsPromises.readdir(target)).length > 0) return { collision: file, paths: [] };
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
  return { collision: null, paths };
}

const collectEmptyTree = async (folder: string, turns: readonly Turn[], deps: FolderDeps, bottomUp: string[], budget: { left: number }): Promise<boolean> => {
  if (--budget.left < 0) return false;
  const stats = await deps.fsPromises.lstat(folder);
  if (!stats.isDirectory() || !createdWithin(stats, turns)) return false;
  for (const entry of await deps.fsPromises.readdir(folder, { withFileTypes: true })) {
    if (!entry.isDirectory() || !(await collectEmptyTree(deps.path.join(folder, entry.name), turns, deps, bottomUp, budget))) return false;
  }
  bottomUp.push(folder);
  return true;
};

const removeIfMadeWithin = async (folder: string, turns: readonly Turn[], deps: FolderDeps) => {
  const bottomUp: string[] = [];
  try {
    if (await deps.fsPromises.realpath(folder) !== folder) return false;
    if (!(await collectEmptyTree(folder, turns, deps, bottomUp, { left: ENTRY_BUDGET }))) return false;
    for (const target of bottomUp) {
      if (await deps.fsPromises.realpath(target) !== target) return false;
      await deps.fsPromises.rmdir(target);
    }
    return true;
  } catch {
    return false;
  }
};

export async function removeRevertedFolders({ directory, files, turns: reverted }: RevertedFoldersInput, deps: FolderDeps): Promise<string[]> {
  const { path, fsPromises } = deps;
  const root = await findRepositoryRoot(directory, deps);
  if (!root || !reportsCreationTimes(await fsPromises.lstat(directory))) return [];
  const now = Date.now();
  const turns = reverted.map(({ since, until }) => ({ since, until: until ?? now }));
  const since = Math.min(...turns.map((turn) => turn.since));
  const removed: string[] = [];
  const removeEmptyFolders = async (start: string, within: readonly Turn[]) => {
    let folder = start;
    while (isStrictlyInside(folder, directory, path)) {
      if (!(await removeIfMadeWithin(folder, within, deps))) return;
      removed.push(folder);
      folder = path.dirname(folder);
    }
  };
  const sinceFirstTurn = [{ since, until: Number.POSITIVE_INFINITY }];
  for (const file of files) await removeEmptyFolders(path.dirname(path.resolve(root, file)), sinceFirstTurn);

  const { untracked, ignored } = await deps.listUntrackedFolders(directory);
  for (const relative of [...ignored, ...untracked]) {
    const folder = path.resolve(directory, relative);
    if (!isStrictlyInside(folder, directory, path)) continue;
    if (!(await removeIfMadeWithin(folder, turns, deps))) continue;
    removed.push(folder);
    await removeEmptyFolders(path.dirname(folder), turns);
  }
  return removed;
}
