import path from 'node:path';

type DirectoryValue = string | string[];

const SPACES_ROOT = '/spaces';

export const normalizeRemoteDirectory = (value: DirectoryValue) => {
  if (Array.isArray(value)) return null;
  if (value.trim() === '') return null;
  const normalized = path.posix.normalize(value.trim().replace(/\\/g, '/'));
  return normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
};

export const isUnderDirectory = (directory: string, root: string) => directory === root || directory.startsWith(`${root}/`);

export const isSpaceDirectory = (value: DirectoryValue) => {
  const directory = normalizeRemoteDirectory(value);
  return directory !== null && isUnderDirectory(directory, SPACES_ROOT);
};

export const spaceIdOfSpaceDirectory = (value: DirectoryValue) => {
  const directory = normalizeRemoteDirectory(value);
  if (directory === null) throw new TypeError("Cannot read properties of null (reading 'slice')");
  return directory.slice(SPACES_ROOT.length + 1).split('/')[0] ?? '';
};

const SPACE_WORK_DIRECTORY = /^\/spaces\/[0-9a-f]{12}(?:\/|$)/;

export type RemoteDirectoryKind = 'space' | null;

export const remoteDirectoryKind = (directory: string): RemoteDirectoryKind => (SPACE_WORK_DIRECTORY.test(directory) ? 'space' : null);
