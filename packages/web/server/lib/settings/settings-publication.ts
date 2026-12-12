import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

type PublicationFs = Pick<typeof fs, 'mkdir' | 'writeFile' | 'open' | 'rename' | 'chmod' | 'rm'> & {
  lstat?: (filePath: string) => Promise<{ isSymbolicLink(): boolean }>;
  realpath?: (filePath: string) => Promise<string>;
  readlink?: (filePath: string) => Promise<string>;
};

const MAX_SYMLINK_DEPTH = 40;
const hasErrorCode = (error: unknown): error is { code?: unknown } => error != null && Object(error) === error;

const resolveDanglingSymlinkTarget = async (
  filePath: string,
  lstat: NonNullable<PublicationFs['lstat']>,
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
    const target = await readlink(current);
    current = path.resolve(path.dirname(current), target);
  }

  throw Object.assign(new Error(`Too many levels of symbolic links: ${filePath}`), { code: 'ELOOP' });
};

const resolvePublishTarget = async (filePath: string, fsPromises: PublicationFs): Promise<string> => {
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

  return resolveDanglingSymlinkTarget(filePath, fsPromises.lstat, fsPromises.readlink);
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
