import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

type PublicationFs = Pick<typeof fs, 'mkdir' | 'writeFile' | 'open' | 'rename' | 'chmod' | 'rm'>;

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
  const directory = path.dirname(filePath);
  const created = await fsPromises.mkdir(directory, { recursive: true, mode: 0o700 });
  if (created && process.platform !== 'win32') await fsPromises.chmod(directory, 0o700);
  const temporary = `${filePath}.tmp-${process.pid}-${Date.now()}-${randomUUID()}`;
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
    await replaceFile(temporary, filePath);
    afterReplace?.();
    if (process.platform !== 'win32') await fsPromises.chmod(filePath, 0o600);
  } catch (error) {
    await fsPromises.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
};
