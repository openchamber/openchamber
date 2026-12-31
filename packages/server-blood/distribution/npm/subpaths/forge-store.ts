import { randomUUID } from 'node:crypto';
import type fs from 'node:fs/promises';
import { dirname } from 'node:path';
import { withSourceControlFileLock } from './lib/source-control/file-lock.js';
import { hasSourceControlErrorCode } from './lib/source-control/input-guards.js';
import type { JsonValue } from './lib/shared/json-values.js';

export function forgeStore(file: string, fsImpl: typeof fs, waitMs: number) {
  let pending = Promise.resolve();
  function transaction<T>(operation: () => Promise<T>): Promise<T> {
    const next = pending.then(() => withSourceControlFileLock<T>(`${file}.lock`, operation, { fsImpl, waitMs }));
    pending = next.then(() => undefined, () => undefined);
    return next;
  }
  async function read(empty: () => JsonValue): Promise<JsonValue> {
    try { return JSON.parse(await fsImpl.readFile(file, 'utf8')); }
    catch (error) {
      if (hasSourceControlErrorCode(error) && error.code === 'ENOENT') return empty();
      throw error;
    }
  }
  async function save(value: JsonValue) {
    await fsImpl.mkdir(dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await fsImpl.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      await fsImpl.chmod(temporary, 0o600);
      await fsImpl.rename(temporary, file);
    } catch (error) {
      await fsImpl.rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
  }
  return { transaction, read, save };
}
