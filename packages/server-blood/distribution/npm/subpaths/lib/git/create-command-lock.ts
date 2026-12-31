import { randomUUID } from 'node:crypto';
import type { BigIntStats } from 'node:fs';
import { link, lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/git/create-command-lock.js');
export const removalSafety = binding<Contract['removalSafety']>('git.removalSafety');
const matches = binding<(original: BigIntStats, current: BigIntStats) => boolean>('git.fileMatches');
const lockOf = (marker: string) => join(dirname(marker), 'locked');
const inspect = (path: string) => lstat(path, { bigint: true }).catch(() => null);

export async function markCreateCommand(marker: string | null, value: string) {
  if (!marker) return;
  await writeFile(marker, value);
  try { await link(lockOf(marker), `${marker}.lock`); }
  catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      console.warn('Could not record ownership of the create command lock:', error);
    }
  }
}
export async function readCreateCommand(markPath: string | null) {
  if (!markPath) return null;
  const text = await readFile(markPath, 'utf8').catch(() => null);
  return text === null ? null : { link: text.trim(), markPath };
}
export async function removeWithCreateCommandLock<T>(marker: string | undefined, remove: () => Promise<T>) {
  if (!marker) return remove();
  const recorded = `${marker}.lock`;
  const lock = lockOf(marker);
  const [original, current] = await Promise.all([inspect(recorded), inspect(lock)]);
  if (!original?.isFile() || !current?.isFile() || !matches(original, current)) return remove();
  const claim = `${recorded}.${randomUUID()}`;
  await rename(lock, claim);
  try {
    if (!matches(original, await lstat(claim, { bigint: true }))) throw new Error('The worktree lock changed during removal');
    return await remove();
  } catch (error) {
    try {
      await link(claim, lock);
      await unlink(claim);
    } catch (restore) {
      if (!(restore instanceof Error && 'code' in restore && restore.code === 'EEXIST')) {
        throw new AggregateError([error, restore], 'Could not restore the worktree lock');
      }
    }
    throw error;
  }
}
