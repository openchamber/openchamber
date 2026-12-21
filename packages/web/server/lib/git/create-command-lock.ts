import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export async function markCreateCommand(marker: string | null, link: string) {
  if (!marker) return;
  await fs.writeFile(marker, link);
  try {
    await fs.link(path.join(path.dirname(marker), 'locked'), `${marker}.lock`);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      console.warn('Could not record ownership of the create command lock:', error);
    }
  }
}

export async function readCreateCommand(markPath: string | null) {
  if (!markPath) return null;
  const link = await fs.readFile(markPath, 'utf8').catch(() => null);
  return link === null ? null : { link: link.trim(), markPath };
}

export async function removeWithCreateCommandLock<T>(marker: string | undefined, remove: () => Promise<T>) {
  if (!marker) return remove();
  const recorded = `${marker}.lock`;
  const lock = path.join(path.dirname(marker), 'locked');
  const [original, current] = await Promise.all([recorded, lock].map((file) => fs.lstat(file, { bigint: true }).catch(() => null)));
  if (!original?.isFile() || !current?.isFile() || original.dev !== current.dev || original.ino !== current.ino) return remove();

  const claimed = `${recorded}.${randomUUID()}`;
  await fs.rename(lock, claimed);
  try {
    const held = await fs.lstat(claimed, { bigint: true });
    if (held.dev !== original.dev || held.ino !== original.ino) throw new Error('The worktree lock changed during removal');
    return await remove();
  } catch (error) {
    await fs.link(claimed, lock).then(() => fs.unlink(claimed)).catch((restoreError: NodeJS.ErrnoException) => {
      if (restoreError.code !== 'EEXIST') throw new AggregateError([error, restoreError], 'Could not restore the worktree lock');
    });
    throw error;
  }
}

export function removalSafety(pathname: string, discardChanges: boolean) {
  return { keepUncommittedChanges: !discardChanges, registeredOnly: pathname.endsWith('/checked') };
}
