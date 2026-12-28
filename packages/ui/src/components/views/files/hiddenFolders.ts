import type { FilesAPI } from '@/lib/api/files-api';
import { getFilesViewShowGitignored } from '@/lib/filesViewShowGitignored';
import { shouldIgnoreEntryName } from './view/fileViewEntries';
import { getAncestorPaths, getParentDirectoryPath, isPathWithinRoot } from './view/fileViewPaths';

export const childPath = (directory: string, name: string): string => `${directory.replace(/\/$/, '')}/${name}`;

export const isInShownFolder = (path: string, shownFolders: ReadonlySet<string>): boolean => (
  [...shownFolders].some((folder) => isPathWithinRoot(path, folder))
);

export const findHiddenFolder = async (files: FilesAPI, root: string, path: string, showHidden: boolean): Promise<string | null> => {
  const respectGitignore = !getFilesViewShowGitignored();
  if (path === root || (!respectGitignore && showHidden)) return null;
  const folders = [...getAncestorPaths(path, root), path];
  const hidden = folders.map(async (folder) => {
    const parent = getParentDirectoryPath(folder);
    const name = folder.slice(folder.lastIndexOf('/') + 1);
    if ((!showHidden && name.startsWith('.')) || (respectGitignore && shouldIgnoreEntryName(name))) return true;
    return files.listDirectory(parent, { respectGitignore })
      .then(({ entries }) => !entries.some((entry) => entry.name === name), () => false);
  });
  for (const [index, folder] of folders.entries()) if (await hidden[index]) return folder;
  return null;
};

export const listWithShownFolders = async <T extends { name: string }>(
  list: (respectGitignore: boolean) => Promise<T[]>,
  directory: string,
  respectGitignore: boolean,
  shownFolders: ReadonlySet<string>,
): Promise<T[]> => {
  if (!respectGitignore || isInShownFolder(directory, shownFolders)) return list(false);
  const entries = await list(true);
  if (![...shownFolders].some((folder) => getParentDirectoryPath(folder) === directory)) return entries;
  const listed = new Set(entries.map((entry) => entry.name));
  return (await list(false)).filter(({ name }) => listed.has(name) || isInShownFolder(childPath(directory, name), shownFolders));
};
