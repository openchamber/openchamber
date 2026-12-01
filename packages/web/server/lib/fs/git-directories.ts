import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
import { hasProperties, isString } from '../shared/guards.js';

const MAX_DEPTH = 3;
const MAX_LISTED_FOLDERS = 3000;
const SKIPPED_FOLDER_NAMES = new Set(['node_modules', 'dist', 'build', '.venv', 'target', '.next']);
const LINK_WITHOUT_DIRECTORY_CODES = new Set(['ENOENT', 'ENOTDIR', 'ELOOP']);

type Folder = { dir: string; depth: number };

export const findGitDirectories = async ({ rootPath, fsPromises, path }: {
  rootPath: string;
  fsPromises: Pick<typeof nodeFsPromises, 'realpath' | 'readdir' | 'stat'>;
  path: Pick<typeof nodePath, 'join'>;
}) => {
  const repositories: string[] = [];
  const walkedRealPaths = new Set<string>();
  let foldersLeft = MAX_LISTED_FOLDERS;
  let complete = true;

  const linksToDirectory = async (linkPath: string) => {
    try {
      return (await fsPromises.stat(linkPath)).isDirectory();
    } catch (error) {
      const code = hasProperties(error) ? error.code : undefined;
      if (!isString(code) || !LINK_WITHOUT_DIRECTORY_CODES.has(code)) {
        complete = false;
      }
      return false;
    }
  };

  const listFolder = async ({ dir, depth }: Folder) => {
    let dirents;
    try {
      const realPath = await fsPromises.realpath(dir);
      if (walkedRealPaths.has(realPath)) {
        return null;
      }
      walkedRealPaths.add(realPath);
      dirents = await fsPromises.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (dir === rootPath) {
        throw error;
      }
      complete = false;
      return null;
    }
    foldersLeft -= 1;

    let isRepository = false;
    const names = [];
    for (const dirent of dirents) {
      if (dirent.name === '.git') {
        isRepository = true;
        continue;
      }
      if (!dirent.isDirectory() && !dirent.isSymbolicLink()) {
        continue;
      }
      if (SKIPPED_FOLDER_NAMES.has(dirent.name) || depth >= MAX_DEPTH) {
        continue;
      }
      if (dirent.isSymbolicLink() && !await linksToDirectory(path.join(dir, dirent.name))) {
        continue;
      }
      names.push(dirent.name);
    }
    const subfolders = names.sort().map((name) => ({ dir: path.join(dir, name), depth: depth + 1 }));
    return { isRepository: isRepository && dir !== rootPath, subfolders };
  };

  const walk = async (queue: Folder[], insideRepositories: Folder[]) => {
    let index = 0;
    for (; index < queue.length && foldersLeft > 0; index += 1) {
      const folder = queue[index];
      if (!folder) break;
      const listing = await listFolder(folder);
      if (!listing) continue;
      if (listing.isRepository) {
        repositories.push(folder.dir);
      }
      const next = listing.isRepository ? insideRepositories : queue;
      for (const subfolder of listing.subfolders) {
        next.push(subfolder);
      }
    }
    if (index < queue.length) {
      complete = false;
    }
  };

  const insideRepositories: Folder[] = [];
  await walk([{ dir: rootPath, depth: 0 }], insideRepositories);
  await walk(insideRepositories, insideRepositories);
  return { repositories, complete };
};
