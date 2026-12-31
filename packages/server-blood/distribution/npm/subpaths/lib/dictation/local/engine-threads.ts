import { availableParallelism } from 'node:os';
import { readFileSync } from 'node:fs';
import { binding } from '../../../native.js';

const quota = binding<(read: (file: string) => string | undefined) => number>('speechLocal.threads');
type Options = { platform?: NodeJS.Platform; parallelism?: number; readText?: (file: string) => string };

export function resolveEngineThreads({
  platform = process.platform, parallelism = availableParallelism(), readText = file => readFileSync(file, 'utf8'),
}: Options = {}) {
  let max = 8;
  if (platform === 'linux') {
    try {
      max = quota(file => {
        try { return readText(file); }
        catch (error) {
          if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return undefined;
          throw error;
        }
      });
    } catch { max = 2; }
  }
  return Math.max(1, Math.min(max, parallelism));
}
