import type fs from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

export function createSettingsFileReplace(files: Pick<typeof fs, 'open' | 'rename' | 'copyFile' | 'rm'>) {
  async function flushToDisk(path: string) {
    const file = await files.open(path, 'r+');
    try {
      await file.sync();
    } finally {
      await file.close();
    }
  }
  async function replaceFile(source: string, target: string) {
    for (let attempt = 1; attempt <= 6; attempt++) {
      try {
        await files.rename(source, target);
        return;
      } catch (error) {
        if (process.platform !== 'win32' || !error || typeof error !== 'object' || !('code' in error)
          || !['EPERM', 'EACCES', 'EBUSY'].some(code => code === error.code)) throw error;
        if (attempt < 6) await sleep(25 * attempt);
      }
    }
    try {
      await files.copyFile(source, target);
      await flushToDisk(target).catch(error => console.warn(`Could not flush ${target} after copying it in place:`, error));
    } finally {
      await files.rm(source, { force: true }).catch(() => undefined);
    }
  }
  return { replaceFile, flushToDisk };
}
