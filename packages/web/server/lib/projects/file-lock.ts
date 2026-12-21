import type fsModule from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import type { PlatformPath } from 'node:path';
import { isRecord } from '../shared/object-guards.js';

const PROJECT_FILE_LOCK_WAIT_MS = 10_000;
const PROJECT_FILE_LOCK_STALE_MS = 60_000;
const PROJECT_FILE_LOCK_RETRY_MS = 20;

const isJsonObject = (value: unknown): value is Record<string, unknown> => isRecord(value);
const hasReadableErrorFields = (value: unknown): value is { code?: unknown } => value !== null && value !== undefined;

export const createProjectFileLocks = ({ fsPromises, path }: {
  fsPromises: Pick<typeof fsModule, 'mkdir' | 'open' | 'readFile' | 'stat' | 'unlink'>;
  path: Pick<PlatformPath, 'basename' | 'dirname'>;
}) => {
  const writeLocks = new Map<string, Promise<void>>();

  const isProcessAlive = (pid: number) => {
    if (!Number.isInteger(pid) || pid <= 0) {
      return false;
    }
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return hasReadableErrorFields(error) && error.code === 'EPERM';
    }
  };

  const acquireFileLock = async (configPath: string) => {
    const lockPath = `${configPath}.lock`;
    const startedAt = Date.now();

    await fsPromises.mkdir(path.dirname(configPath), { recursive: true });

    while (Date.now() - startedAt < PROJECT_FILE_LOCK_WAIT_MS) {
      let handle: FileHandle | undefined;
      try {
        const opened = await fsPromises.open(lockPath, 'wx');
        handle = opened;
        const lockPayload = {
          pid: process.pid,
          at: Date.now(),
        };
        await handle.writeFile(JSON.stringify(lockPayload));
        return {
          release: async () => {
            try {
              await opened.close();
            } catch {
              void 0;
            }
            try {
              const raw = await fsPromises.readFile(lockPath, 'utf8');
              const parsed: unknown = JSON.parse(raw);
              if (Number(isJsonObject(parsed) ? parsed.pid : undefined) !== process.pid) {
                return;
              }
              await fsPromises.unlink(lockPath);
            } catch {
              return;
            }
          },
        };
      } catch (error) {
        if (handle) {
          try {
            await handle.close();
          } catch {
            void 0;
          }
        }
        if (!hasReadableErrorFields(error) || error.code !== 'EEXIST') {
          throw error;
        }

        try {
          const raw = await fsPromises.readFile(lockPath, 'utf8');
          const parsed: unknown = JSON.parse(raw);
          const lockPid = Number(isJsonObject(parsed) ? parsed.pid : undefined);
          const lockAt = Number(isJsonObject(parsed) ? parsed.at : undefined);
          const staleByPid = Number.isInteger(lockPid) && lockPid > 0 && !isProcessAlive(lockPid);
          const staleByAge = Number.isFinite(lockAt) && (Date.now() - lockAt) > PROJECT_FILE_LOCK_STALE_MS;
          if (staleByPid || staleByAge || !Number.isInteger(lockPid)) {
            await fsPromises.unlink(lockPath).catch(() => {});
            continue;
          }
        } catch {
          try {
            const stat = await fsPromises.stat(lockPath);
            const mtimeMs = Number(stat?.mtimeMs);
            if (Number.isFinite(mtimeMs) && (Date.now() - mtimeMs) > PROJECT_FILE_LOCK_STALE_MS) {
              await fsPromises.unlink(lockPath).catch(() => {});
              continue;
            }
          } catch {
            void 0;
          }
        }

        await new Promise((resolve) => {
          setTimeout(resolve, PROJECT_FILE_LOCK_RETRY_MS);
        });
      }
    }

    throw new Error(`timeout acquiring project config lock for ${path.basename(configPath)}`);
  };

  const withFileWriteLock = async <Result>(key: string, filePath: string, mutate: () => Promise<Result>) => {
    const previous = writeLocks.get(key) || Promise.resolve();
    let release: (() => void) | undefined;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.finally(() => next);
    writeLocks.set(key, chained);

    await previous;
    try {
      const fileLock = await acquireFileLock(filePath);
      try {
        return await mutate();
      } finally {
        await fileLock.release();
      }
    } finally {
      release?.();
      const current = writeLocks.get(key);
      if (current === chained) {
        writeLocks.delete(key);
      }
    }
  };

  return { withFileWriteLock };
};
