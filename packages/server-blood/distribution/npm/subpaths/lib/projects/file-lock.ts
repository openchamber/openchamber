import type { FileHandle } from 'node:fs/promises';
import { binding } from '../../native.js';
import { isRecord } from '../shared/object-guards.js';
import type { createProjectFileLocks as Create } from '../../../contracts/lib/projects/file-lock.js';

function alive(pid: number) {
  try { process.kill(pid, 0); return true; } catch (error) {
    return isRecord(error) && error.code === 'EPERM';
  }
}
const stale = binding<(pid: number | undefined, at: number, probe: typeof alive) => boolean>('spaces.lockStale');

export const createProjectFileLocks: typeof Create = ({ fsPromises: fs, path }) => {
  const pending = new Map<string, Promise<void>>();
  async function owner(lock: string) {
    const data: unknown = JSON.parse(await fs.readFile(lock, 'utf8'));
    return { pid: Number(isRecord(data) ? data.pid : undefined), at: Number(isRecord(data) ? data.at : undefined) };
  }
  async function abandoned(lock: string) {
    try {
      const { pid, at } = await owner(lock);
      return stale(pid, at, alive);
    } catch {
      try { return stale(undefined, Number((await fs.stat(lock))?.mtimeMs), alive); } catch { return false; }
    }
  }
  async function acquire(file: string) {
    const lock = `${file}.lock`;
    const start = Date.now();
    await fs.mkdir(path.dirname(file), { recursive: true });
    while (Date.now() - start < 10000) {
      let handle: FileHandle | undefined;
      try {
        const opened = await fs.open(lock, 'wx');
        handle = opened;
        await opened.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
        return async () => {
          await opened.close().catch(() => undefined);
          try {
            if ((await owner(lock)).pid === process.pid) await fs.unlink(lock);
          } catch { return; }
        };
      } catch (error) {
        await handle?.close().catch(() => undefined);
        if (!isRecord(error) || error.code !== 'EEXIST') throw error;
        if (await abandoned(lock)) await fs.unlink(lock).catch(() => undefined);
        else await new Promise(resolve => setTimeout(resolve, 20));
      }
    }
    throw new Error(`timeout acquiring project config lock for ${path.basename(file)}`);
  }
  const withFileWriteLock: ReturnType<typeof Create>['withFileWriteLock'] = async (key, file, mutate) => {
    const previous = pending.get(key) ?? Promise.resolve();
    const next = Promise.withResolvers<void>();
    pending.set(key, next.promise);
    await previous;
    try {
      const release = await acquire(file);
      try { return await mutate(); } finally { await release(); }
    } finally {
      next.resolve();
      if (pending.get(key) === next.promise) pending.delete(key);
    }
  };
  return { withFileWriteLock };
};
