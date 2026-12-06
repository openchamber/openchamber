import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
import type { Stats } from 'node:fs';
import { z } from 'zod';

type FolderDeps = {
  fsPromises: Pick<typeof nodeFsPromises, 'lstat' | 'realpath' | 'rmdir'>;
  path: Pick<typeof nodePath, 'dirname' | 'join' | 'relative' | 'resolve' | 'isAbsolute' | 'sep'>;
};

export type RevertedFoldersInput = {
  directory: string;
  files: readonly string[];
  since: number;
};

export const revertedFoldersBodySchema = z.object({ files: z.array(z.string()), since: z.number().finite() });

const isStrictlyInside = (candidate: string, root: string, path: FolderDeps['path']) => {
  const relative = path.relative(root, candidate);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

const createdSince = (stats: Stats, since: number) => (
  stats.isDirectory()
  && stats.birthtimeMs > 0
  && stats.birthtimeMs >= since
  && stats.birthtimeMs !== stats.ctimeMs
);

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

const removeIfCreatedAndEmpty = async (folder: string, since: number, { fsPromises }: FolderDeps) => {
  try {
    if (await fsPromises.realpath(folder) !== folder) return false;
    if (!createdSince(await fsPromises.lstat(folder), since)) return false;
    await fsPromises.rmdir(folder);
    return true;
  } catch {
    return false;
  }
};

export async function removeRevertedFolders({ directory, files, since }: RevertedFoldersInput, deps: FolderDeps): Promise<string[]> {
  const { path } = deps;
  const root = await findRepositoryRoot(directory, deps);
  if (!root) return [];
  const removed: string[] = [];
  const visited = new Set<string>();
  for (const file of files) {
    let folder = path.dirname(path.resolve(root, file));
    while (isStrictlyInside(folder, directory, path) && !visited.has(folder)) {
      visited.add(folder);
      if (!(await removeIfCreatedAndEmpty(folder, since, deps))) break;
      removed.push(folder);
      folder = path.dirname(folder);
    }
  }
  return removed;
}
