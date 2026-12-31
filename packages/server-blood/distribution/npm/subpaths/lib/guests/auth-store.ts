import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { hasErrorCode } from './input-guards.js';
import type * as API from '../../../contracts/lib/guests/auth-store.js';
import type { GuestAuthEntry } from '../../../contracts/lib/guests/auth-store.js';
export type { GuestAuthEntry };

const key = z.string().regex(/^[a-z][a-z0-9-]*$/);
const value = z.string().max(2000);
const name = z.string().min(1);
const time = z.number().int().positive();
const target = z.object({ apiOrigin: name, authorizeUrl: name.optional(), tokenUrl: name.optional() });
const entry = z.object({
  clientId: name.optional(), clientSecret: name.optional(), accessToken: name.optional(), refreshToken: name.nullable().optional(),
  tokenType: name.optional(), expiresAt: time.nullable().optional(), account: z.string().max(200).optional(),
  settings: z.record(key, value).optional(), extensionSettings: z.record(key, z.object({ value, secret: z.boolean() })).optional(),
  authorizedAt: time.optional(), target: target.optional(), clientTarget: target.optional(),
});
const schema = z.object({ guests: z.record(key, entry) });
type Store = z.output<typeof schema>;
type Patch = Parameters<typeof API.patchGuestAuth>;
const clone = (current: GuestAuthEntry | null) => ({ ...current });
const apply = binding<(guests: Store['guests'], id: string, patch: Patch[1], expect: Patch[3], copy: typeof clone) =>
  boolean>('spaces.authPatch');
const directory = name.refine(path => !path.includes('\0') && isAbsolute(path));
export function guestAuthPersistPath(dataDir: string) {
  const parsed = directory.safeParse(dataDir);
  if (!parsed.success) throw new Error('Guest auth needs an absolute OpenChamber data dir');
  return join(parsed.data, 'guest-auth.json');
}
export async function readGuestAuthStore(file: string): Promise<Store> {
  let text: string;
  try { text = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '').trim(); }
  catch (error) {
    if (error instanceof Error && hasErrorCode(error) && error.code === 'ENOENT') return { guests: {} };
    throw error;
  }
  if (!text) return { guests: {} };
  try { return schema.parse(JSON.parse(text)); }
  catch { throw new Error('Invalid guest auth store'); }
}
const writes = new Map<string, Promise<void>>();
let sequence = 0;
function serialize<T>(file: string, run: () => Promise<T>) {
  const result = (writes.get(file) ?? Promise.resolve()).then(run);
  const queued = result.then(() => undefined, () => undefined).finally(() => {
    if (writes.get(file) === queued) writes.delete(file);
  });
  writes.set(file, queued);
  return result;
}
async function save(file: string, store: Store) {
  const checked = schema.safeParse(store);
  if (!checked.success) throw new Error('Invalid guest auth store');
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${++sequence}`;
  await writeFile(temp, `${JSON.stringify(checked.data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await rename(temp, file);
  await chmod(file, 0o600);
}
export const getGuestAuth: typeof API.getGuestAuth = async (id, file) => (await readGuestAuthStore(file)).guests[id] ?? null;
export const patchGuestAuth: typeof API.patchGuestAuth = (id, patch, file, expect = null) => serialize(file, async () => {
  const store = await readGuestAuthStore(file);
  if (apply(store.guests, id, patch, expect, clone)) await save(file, store);
  return store.guests[id] ?? null;
});
export const dropGuestTokens: typeof API.dropGuestTokens = async (id, file, expect = null) => {
  if (!await getGuestAuth(id, file)) return null;
  return patchGuestAuth(id, {
    accessToken: undefined, refreshToken: undefined, target: undefined, tokenType: undefined,
    expiresAt: undefined, account: undefined, authorizedAt: undefined,
  }, file, expect);
};
export const forgetGuestAuth: typeof API.forgetGuestAuth = (id, file) => serialize(file, async () => {
  const store = await readGuestAuthStore(file);
  if (!(id in store.guests)) return;
  delete store.guests[id];
  await save(file, store);
});
