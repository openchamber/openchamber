import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import type { Stats } from 'node:fs';
import path from 'node:path';
import { binding } from '../../native.js';
import { birthtimeHoldsStill } from '../git/directory-birthtime.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { withSourceControlFileLock } from './file-lock.js';
type Resolve = typeof import('../../../contracts/lib/source-control/repository-id-storage.js').resolveRepositoryFilesystemId;
const digest = (...parts: string[]) => createHash('sha256').update(parts.join('\0')).digest('base64url');
const decide = binding<{
  (dir: string, stats: Stats, stored: unknown, stable: undefined, hash: typeof digest): string | null;
  (dir: string, stats: Stats, stored: unknown, stable: boolean, hash: typeof digest): string | { repositoryId: string };
}>('forges.repoStorage');
export const resolveRepositoryFilesystemId: Resolve = async (dir, { fsImpl: io = fs } = {}) => {
  const stats = await io.stat(dir);
  const file = path.join(openChamberDataDir(), 'repository-identities', `${digest(dir)}.json`);
  const read = async () => {
    try { return JSON.parse(await io.readFile(file, 'utf8')); }
    catch (error) {
      if (error instanceof SyntaxError) return null;
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return undefined;
      throw error;
    }
  };
  const id = decide(dir, stats, await read(), undefined, digest);
  if (id) return id;
  return withSourceControlFileLock(`${file}.lock`, async () => {
    const snapshot = await io.stat(dir);
    const stored = await read();
    const cached = decide(dir, snapshot, stored, undefined, digest);
    if (cached) return cached;
    const result = decide(dir, snapshot, stored, await birthtimeHoldsStill(io, path, dir, snapshot), digest);
    if (typeof result === 'string') return result;
    const tmp = `${file}.${randomUUID()}.tmp`;
    try {
      await io.writeFile(tmp, `${JSON.stringify(result)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      await io.chmod(tmp, 0o600);
      await io.rename(tmp, file);
    } catch (error) {
      await io.rm(tmp, { force: true }).catch(() => undefined);
      throw error;
    }
    return result.repositoryId;
  }, { fsImpl: io });
};
