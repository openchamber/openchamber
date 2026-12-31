import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import type fs from 'node:fs/promises';
import { dirname } from 'node:path';
import { withSourceControlFileLock } from './lib/source-control/file-lock.js';

export function privateGitFile(path: string, fsImpl: typeof fs, waitMs: number, invalid: () => Error, maxBytes = Infinity) {
  let tail = Promise.resolve();
  function locked<T>(work: () => Promise<T>) {
    const operation = tail.then(() => withSourceControlFileLock(`${path}.lock`, work, { fsImpl, waitMs }));
    tail = operation.then(() => undefined, () => undefined);
    return operation;
  }
  async function load<T>(empty: T, parse: (data: string) => T, fail: (cause: Error) => Error = invalid) {
    const file = await fsImpl.open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch(error => {
      if (error?.code === 'ENOENT') return null;
      throw error?.code === 'ELOOP' ? invalid() : error;
    });
    if (!file) return empty;
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > maxBytes || (process.platform !== 'win32' && (info.mode & 0o077))) throw invalid();
      return parse(await file.readFile('utf8'));
    } catch (error) {
      throw error instanceof Error ? fail(error) : invalid();
    } finally { await file.close(); }
  }
  async function save(data: string) {
    await fsImpl.mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.${randomUUID()}.tmp`;
    try {
      await fsImpl.writeFile(tmp, data, { mode: 0o600, flag: 'wx', encoding: 'utf8' });
      await fsImpl.chmod(tmp, 0o600);
      await fsImpl.rename(tmp, path);
    } catch (error) {
      await fsImpl.rm(tmp, { force: true }).catch(() => undefined);
      throw error;
    }
  }
  return { locked, load, save };
}
