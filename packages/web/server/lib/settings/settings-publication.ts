import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export type PublishTargetFs = {
  lstat?: (filePath: string) => Promise<{ isSymbolicLink(): boolean }>;
  realpath?: (filePath: string) => Promise<string>;
  readlink?: (filePath: string) => Promise<string>;
};

type PublicationFs = Pick<typeof fs, 'mkdir' | 'writeFile' | 'open' | 'rename' | 'chmod' | 'rm'> & PublishTargetFs;

const MAX_SYMLINK_DEPTH = 40;
const hasErrorCode = (error: unknown): error is { code?: unknown } => error != null && Object(error) === error;

const nextSymlinkPath = async (
  current: string,
  target: string,
  realpath: NonNullable<PublishTargetFs['realpath']>,
): Promise<string> => {
  if (path.isAbsolute(target)) return target;
  const directory = path.dirname(current);
  let physicalDirectory = directory;
  try {
    physicalDirectory = await realpath(directory);
  } catch (error) {
    if (!hasErrorCode(error) || error.code !== 'ENOENT') {
      throw error;
    }
  }
  return path.resolve(physicalDirectory, target);
};

const resolveDanglingSymlinkTarget = async (
  filePath: string,
  lstat: NonNullable<PublicationFs['lstat']>,
  realpath: NonNullable<PublicationFs['realpath']>,
  readlink: NonNullable<PublicationFs['readlink']>,
): Promise<string> => {
  let current = filePath;
  for (let depth = 0; depth < MAX_SYMLINK_DEPTH; depth += 1) {
    let stat;
    try {
      stat = await lstat(current);
    } catch (error) {
      if (hasErrorCode(error) && error.code === 'ENOENT') {
        return current;
      }
      throw error;
    }
    if (!stat.isSymbolicLink()) {
      return current;
    }
    current = await nextSymlinkPath(current, await readlink(current), realpath);
  }

  throw Object.assign(new Error(`Too many levels of symbolic links: ${filePath}`), { code: 'ELOOP' });
};

export const resolvePublishTarget = async (filePath: string, fsPromises: PublishTargetFs): Promise<string> => {
  if (!fsPromises.lstat || !fsPromises.realpath || !fsPromises.readlink) {
    return filePath;
  }

  let linkStat;
  try {
    linkStat = await fsPromises.lstat(filePath);
  } catch (error) {
    if (hasErrorCode(error) && error.code === 'ENOENT') {
      return filePath;
    }
    throw error;
  }

  if (!linkStat.isSymbolicLink()) {
    return filePath;
  }

  try {
    return await fsPromises.realpath(filePath);
  } catch (error) {
    if (!hasErrorCode(error) || error.code !== 'ENOENT') {
      throw error;
    }
  }

  return resolveDanglingSymlinkTarget(filePath, fsPromises.lstat, fsPromises.realpath, fsPromises.readlink);
};

export const resolvePublishWatchDirectories = async (
  filePath: string,
  fsPromises: PublishTargetFs,
): Promise<string[]> => {
  const { lstat, realpath, readlink } = fsPromises;
  const directories = new Set<string>();
  if (!lstat || !realpath || !readlink) return [path.dirname(filePath)];

  const addDirectory = async (directory: string) => {
    try {
      directories.add(await realpath(directory));
    } catch (error) {
      if (!hasErrorCode(error) || error.code !== 'ENOENT') throw error;
      directories.add(directory);
    }
  };

  let current = filePath;
  for (let depth = 0; depth < MAX_SYMLINK_DEPTH; depth += 1) {
    let stat;
    try {
      stat = await lstat(current);
    } catch (error) {
      if (hasErrorCode(error) && error.code === 'ENOENT') {
        await addDirectory(path.dirname(current));
        return [...directories];
      }
      throw error;
    }
    await addDirectory(path.dirname(current));
    if (!stat.isSymbolicLink()) return [...directories];
    current = await nextSymlinkPath(current, await readlink(current), realpath);
  }

  throw Object.assign(new Error(`Too many levels of symbolic links: ${filePath}`), { code: 'ELOOP' });
};

export const publishSettingsFile = async (filePath: string, text: string, {
  fsPromises = fs,
  replaceFile = fsPromises.rename,
  beforeReplace,
  afterReplace,
}: {
  fsPromises?: PublicationFs;
  replaceFile?: (source: string, target: string) => Promise<void>;
  beforeReplace?: (() => Promise<void>) | undefined;
  afterReplace?: (() => void) | undefined;
} = {}) => {
  const targetPath = await resolvePublishTarget(filePath, fsPromises);
  const directory = path.dirname(targetPath);
  const created = await fsPromises.mkdir(directory, { recursive: true, mode: 0o700 });
  if (created && process.platform !== 'win32') await fsPromises.chmod(directory, 0o700);
  const temporary = `${targetPath}.tmp-${process.pid}-${Date.now()}-${randomUUID()}`;
  try {
    await fsPromises.writeFile(temporary, text, { encoding: 'utf8', mode: 0o600 });
    const handle = await fsPromises.open(temporary, 'r+');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (process.platform !== 'win32') await fsPromises.chmod(temporary, 0o600);
    if (beforeReplace) await beforeReplace();
    await replaceFile(temporary, targetPath);
    afterReplace?.();
    if (process.platform !== 'win32') await fsPromises.chmod(targetPath, 0o600);
  } catch (error) {
    await fsPromises.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
};
