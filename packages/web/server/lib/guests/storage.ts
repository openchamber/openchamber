import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { GUEST_STORAGE_KEY_MAX, GUEST_STORAGE_KEYS_MAX, GUEST_STORAGE_TOTAL_BYTES, GUEST_STORAGE_VALUE_BYTES } from '@openchamber/sdk';
import type { guestStorageRequestSchema } from '@openchamber/sdk/schemas';
import { hasErrorCode } from './input-guards.js';

const stores = new Map<string, Promise<unknown>>();
const documentSchema = z.record(z.string().min(1).max(GUEST_STORAGE_KEY_MAX), z.json());
const storagePath = (persistPath: string, id: string) => {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error('Invalid extension identity');
  return path.join(path.dirname(persistPath), 'guest-storage', `${id}.json`);
};

export const guestDataDir = (persistPath: string, id: string) => {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error('Invalid extension identity');
  return path.join(path.dirname(persistPath), 'guest-data', id);
};

const removeTreeExceptHeldFolders = async (dir: string): Promise<void> => {
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch (error) {
    if (!hasErrorCode(error) || error.code !== 'EBUSY') throw error;
    // external: #9861 Windows deletes nothing in a folder that a program the service left running works in.
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) await removeTreeExceptHeldFolders(target);
      else await fs.rm(target, { force: true });
    }
  }
};

export const removeGuestData = (persistPath: string, id: string) => removeTreeExceptHeldFolders(guestDataDir(persistPath, id));

const withStorageLock = async <T>(file: string, operation: () => Promise<T>) => {
  const previous = stores.get(file) ?? Promise.resolve();
  const pending = previous.catch(() => {}).then(operation);
  stores.set(file, pending);
  try {
    return await pending;
  } finally {
    if (stores.get(file) === pending) stores.delete(file);
  }
};

export const removeGuestStorage = (persistPath: string, id: string) => {
  const file = storagePath(persistPath, id);
  return withStorageLock(file, () => fs.rm(file, { force: true }));
};

export const runGuestStorage = (persistPath: string, id: string, request: z.infer<typeof guestStorageRequestSchema>, authorize: () => Promise<void>) => {
  const file = storagePath(persistPath, id);
  return withStorageLock(file, async () => {
    await authorize();
    let entries = new Map<string, z.infer<typeof documentSchema>[string]>();
    try {
      const stat = await fs.stat(file);
      if (stat.size > GUEST_STORAGE_TOTAL_BYTES) throw new Error('Storage exceeds its size limit');
      const parsed = documentSchema.parse(JSON.parse(await fs.readFile(file, 'utf8')));
      entries = new Map(Object.entries(parsed));
    } catch (error) {
      if (!(hasErrorCode(error) && error.code === 'ENOENT')) throw error;
    }
    if (request.op === 'get') {
      return entries.has(request.key)
        ? { storage: true, op: 'get', found: true, value: entries.get(request.key) }
        : { storage: true, op: 'get', found: false };
    }
    if (request.op === 'keys') return { storage: true, op: 'keys', keys: [...entries.keys()].sort() };
    if (request.op === 'set') {
      if (Buffer.byteLength(JSON.stringify(request.value)) > GUEST_STORAGE_VALUE_BYTES) throw new Error('Storage value exceeds 64 KiB');
      entries.set(request.key, request.value);
    } else {
      entries.delete(request.key);
    }
    const data = JSON.stringify(Object.fromEntries(entries));
    if (entries.size > GUEST_STORAGE_KEYS_MAX || Buffer.byteLength(data) > GUEST_STORAGE_TOTAL_BYTES) throw new Error('Extension storage is full');
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, data, { mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true });
    }
    return { storage: true, op: request.op };
  });
};
