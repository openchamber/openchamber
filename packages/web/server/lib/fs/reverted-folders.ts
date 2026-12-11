import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
import type { Stats } from 'node:fs';
import { z } from 'zod';

export type UntrackedFolders = { untracked: string[]; ignored: string[] };

type FolderDeps = {
  fsPromises: Pick<typeof nodeFsPromises, 'lstat' | 'readdir' | 'realpath' | 'rm' | 'rmdir'>;
  path: Pick<typeof nodePath, 'dirname' | 'join' | 'relative' | 'resolve' | 'isAbsolute' | 'sep'>;
  listUntrackedFolders: (directory: string) => Promise<UntrackedFolders>;
};

type Turn = { since: number; until: number };

export type RevertedFoldersInput = {
  directory: string;
  files: readonly string[];
  removeIgnored?: string[] | undefined;
  turns: readonly { since: number; until: number | null }[];
};

export type RevertedFoldersResult = { removed: string[]; needsConfirmation: string[]; checkedAt: number };

export const revertedFoldersBodySchema = z.object({
  files: z.array(z.string()),
  removeIgnored: z.array(z.string()).optional(),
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

const findRepositoryRoot = async (directory: string, { fsPromises, path }: FolderDeps) => {
  let current = directory;
  for (;;) {
    try {
      await fsPromises.lstat(path.join(current, '.git'));
      return current;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
};

const madeWithin = async (folder: string, turns: readonly Turn[], withFiles: boolean, deps: FolderDeps, budget: { left: number }): Promise<boolean> => {
  for (const entry of await deps.fsPromises.readdir(folder, { withFileTypes: true })) {
    budget.left -= 1;
    if (budget.left < 0 || (!withFiles && !entry.isDirectory())) return false;
    const target = deps.path.join(folder, entry.name);
    if (!createdWithin(await deps.fsPromises.lstat(target), turns)) return false;
    if (entry.isDirectory() && !(await madeWithin(target, turns, withFiles, deps, budget))) return false;
  }
  return true;
};

const removeEmptyTree = async (folder: string, deps: FolderDeps): Promise<void> => {
  for (const entry of await deps.fsPromises.readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) await removeEmptyTree(deps.path.join(folder, entry.name), deps);
  }
  await deps.fsPromises.rmdir(folder);
};

const madeDuring = async (folder: string, turns: readonly Turn[], withFiles: boolean, deps: FolderDeps) => {
  try {
    if (await deps.fsPromises.realpath(folder) !== folder) return false;
    const stats = await deps.fsPromises.lstat(folder);
    return stats.isDirectory() && createdWithin(stats, turns) && await madeWithin(folder, turns, withFiles, deps, { left: ENTRY_BUDGET });
  } catch {
    return false;
  }
};

const removeIfMadeWithin = async (folder: string, turns: readonly Turn[], withFiles: boolean, deps: FolderDeps) => {
  if (!(await madeDuring(folder, turns, withFiles, deps))) return false;
  try {
    if (withFiles) await deps.fsPromises.rm(folder, { recursive: true });
    else await removeEmptyTree(folder, deps);
    return true;
  } catch {
    return false;
  }
};

export async function removeRevertedFolders({ directory, files, removeIgnored = [], turns: reverted }: RevertedFoldersInput, deps: FolderDeps): Promise<RevertedFoldersResult> {
  const { path, fsPromises } = deps;
  const root = await findRepositoryRoot(directory, deps);
  if (!root || !reportsCreationTimes(await fsPromises.lstat(directory))) return { removed: [], needsConfirmation: [], checkedAt: Date.now() };
  const now = Date.now();
  const turns = reverted.map(({ since, until }) => ({ since, until: until ?? now }));
  const since = Math.min(...turns.map((turn) => turn.since));
  const approved = new Set(removeIgnored.map((folder) => path.resolve(folder)));
  const removed: string[] = [];
  const needsConfirmation: string[] = [];
  const removeEmptyFolders = async (start: string, within: readonly Turn[]) => {
    let folder = start;
    while (isStrictlyInside(folder, directory, path)) {
      if (!(await removeIfMadeWithin(folder, within, false, deps))) return;
      removed.push(folder);
      folder = path.dirname(folder);
    }
  };
  const sinceFirstTurn = [{ since, until: Number.POSITIVE_INFINITY }];
  for (const file of files) await removeEmptyFolders(path.dirname(path.resolve(root, file)), sinceFirstTurn);

  const { untracked, ignored } = await deps.listUntrackedFolders(directory);
  for (const [folders, ignoredFolders] of [[ignored, true], [untracked, false]] as const) {
    for (const relative of folders) {
      const folder = path.resolve(directory, relative);
      if (!isStrictlyInside(folder, directory, path)) continue;
      if (!(await removeIfMadeWithin(folder, turns, false, deps))) {
        if (!ignoredFolders || !(await madeDuring(folder, turns, true, deps))) continue;
        if (!approved.has(folder)) {
          needsConfirmation.push(folder);
          continue;
        }
        if (!(await removeIfMadeWithin(folder, turns, true, deps))) continue;
      }
      removed.push(folder);
      await removeEmptyFolders(path.dirname(folder), turns);
    }
  }
  return { removed, needsConfirmation, checkedAt: now };
}
