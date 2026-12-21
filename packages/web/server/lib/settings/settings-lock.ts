import fs from 'node:fs/promises';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { withSourceControlFileLock } from '../source-control/file-lock.js';

const currentLock = new AsyncLocalStorage<{ path: string; held: boolean }>();

export const withSettingsFileLock = async <Result>(settingsFilePath: string, operation: () => Promise<Result>) => {
  await fs.mkdir(path.dirname(settingsFilePath), { recursive: true, mode: 0o700 });
  return withSourceControlFileLock(`${settingsFilePath}.lock`, () => {
    const lock = { path: settingsFilePath, held: true };
    return currentLock.run(lock, async () => {
      try {
        return await operation();
      } finally {
        lock.held = false;
      }
    });
  }, { waitMs: 10_000 });
};

export const withSettingsRecoveryLock = <Result>(settingsFilePath: string, operation: () => Promise<Result>) => {
  const lock = currentLock.getStore();
  return lock?.held && lock.path === settingsFilePath ? operation() : withSettingsFileLock(settingsFilePath, operation);
};
