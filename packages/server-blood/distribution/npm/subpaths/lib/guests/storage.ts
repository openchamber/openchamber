import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { GUEST_STORAGE_KEY_MAX, GUEST_STORAGE_KEYS_MAX, GUEST_STORAGE_TOTAL_BYTES, GUEST_STORAGE_VALUE_BYTES } from '@openchamber/sdk';
import { z } from 'zod';
import { binding } from '../../native.js';
import { hasErrorCode } from './input-guards.js';
import type * as API from '../../../contracts/lib/guests/storage.js';

type Request = Parameters<typeof API.runGuestStorage>[2];
type Result = Awaited<ReturnType<typeof API.runGuestStorage>>;
const document = z.record(z.string().min(1).max(GUEST_STORAGE_KEY_MAX), z.json());
const limits = { keys: GUEST_STORAGE_KEYS_MAX, value: GUEST_STORAGE_VALUE_BYTES, total: GUEST_STORAGE_TOTAL_BYTES };
const apply = binding<(entries: Map<string, z.JSONType>, request: Request, bounds: typeof limits, size: typeof Buffer.byteLength) =>
  Result | { data: string; result: Result }>('spaces.storageRequest');
function validId(id: string) {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error('Invalid extension identity');
  return id;
}
const pathFor = (file: string, id: string) => join(dirname(file), 'guest-storage', `${validId(id)}.json`);
export const guestDataDir = (file: string, id: string) => join(dirname(file), 'guest-data', validId(id));
export const removeGuestData = (file: string, id: string) => rm(guestDataDir(file, id), { recursive: true, force: true });

const pending = new Map<string, Promise<void | Result>>();
async function serialize<T extends void | Result>(path: string, operation: () => Promise<T>) {
  const task = (pending.get(path) ?? Promise.resolve()).catch(() => undefined).then(operation);
  pending.set(path, task);
  try { return await task; }
  finally { if (pending.get(path) === task) pending.delete(path); }
}
export const removeGuestStorage = (file: string, id: string) => {
  const path = pathFor(file, id);
  return serialize(path, () => rm(path, { force: true }));
};
async function load(path: string) {
  try {
    if ((await stat(path)).size > limits.total) throw new Error('Storage exceeds its size limit');
    return new Map(Object.entries(document.parse(JSON.parse(await readFile(path, 'utf8')))));
  } catch (error) {
    if (!hasErrorCode(error) || error.code !== 'ENOENT') throw error;
    return new Map<string, z.JSONType>();
  }
}
export const runGuestStorage: typeof API.runGuestStorage = (file, id, request, authorize) => {
  const path = pathFor(file, id);
  return serialize(path, async () => {
    await authorize();
    const outcome = apply(await load(path), request, limits, Buffer.byteLength);
    if (!('data' in outcome)) return outcome;
    await mkdir(dirname(path), { recursive: true });
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, outcome.data, { flag: 'wx', mode: 0o600 });
      await rename(temp, path);
    } finally { await rm(temp, { force: true }); }
    return outcome.result;
  });
};
