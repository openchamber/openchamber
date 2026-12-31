import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import {
  GUEST_OPENCODE_PLUGIN_OPTIONS_BYTES_MAX, GUEST_OPENCODE_PLUGIN_OPTIONS_MAX,
  GUEST_OPENCODE_PLUGIN_OPTION_SUBSTITUTION, isOpenCodePluginOptionsObject, resolveOpenCodePluginDefaults,
  resolveOpenCodePluginOptionFields, type GuestOpenCodePluginOptionsUpdate, type OpenCodePluginOptionField,
  type OpenCodePluginOptionsObject,
} from '@openchamber/sdk';
import { openCodePluginOptionsObjectSchema, openCodePluginOptionsSetPayloadSchema } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { withSourceControlFileLock } from '../source-control/file-lock.js';
import {
  acceptsSecretVersion, createPluginSecretMarker, PluginSecretStorageError, readPluginSecretBindings,
  serverPluginSecretVault, unreadableMountedFields, writePluginSecretBindings, type PluginSecretKey, type PluginSecretVault,
} from './plugin-secret-vault.js';
import { hasErrorCode } from './input-guards.js';
import type * as API from '../../../contracts/lib/guests/opencode-plugin-options.js';
export type {
  GuestPluginOptionsAccess, GuestPluginOptionsSnapshot, GuestPluginSecretOptions, UpdateGuestPluginOptionsResult,
} from '../../../contracts/lib/guests/opencode-plugin-options.js';

type Store = Awaited<ReturnType<typeof API.readGuestPluginOptionsStore>>;
type Guest = Parameters<typeof API.readGuestPluginOptions>[0];
type Fields = Map<string, OpenCodePluginOptionField>;
type Input = GuestOpenCodePluginOptionsUpdate;
type Options = OpenCodePluginOptionsObject;
const effective = binding<(fields: Fields, saved: Options | undefined, pattern: RegExp, defaults: Options) =>
  Options>('spaces.pluginEffective');
const validate = binding<(fields: Fields, input: Input, pattern: RegExp) => string | null>('spaces.pluginValidate');
const changes = binding<(fields: Fields, input: Input, secrets: Map<string, string>, current: Options | undefined) =>
  Options>('spaces.pluginChanges');
const panel = z.string().regex(/^[a-z][a-z0-9-]*$/);
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const pending = z.object({
  guestId: panel, installationId: identifier, fieldId: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/), version: identifier,
});
const state = z.object({ installationId: identifier, fields: z.record(z.string(), identifier) });
const schema = z.object({
  guests: z.record(panel, openCodePluginOptionsObjectSchema), secrets: z.record(panel, state).optional(),
  pendingSecretDeletions: z.array(pending).optional(),
});
const directory = z.string().min(1).refine(value => !value.includes('\0') && isAbsolute(value));
const filename = 'guest-plugin-options.json';
const dataRoot = (path: string) => dirname(resolve(path));
const vaultAt = (path: string, provided?: PluginSecretVault) => provided ?? serverPluginSecretVault(dataRoot(path));
const keyOf = ({ guestId, installationId, fieldId, version }: PluginSecretKey) =>
  `${guestId}\0${installationId}\0${fieldId}\0${version}`;
function distinct(keys: PluginSecretKey[]) {
  const result = new Map<string, PluginSecretKey>();
  for (const key of keys) {
    const id = keyOf(key);
    if (!result.has(id)) result.set(id, { ...key });
  }
  return [...result.values()];
}
export function guestPluginOptionsPersistPath(dataDir: string) {
  if (!directory.safeParse(dataDir).success) throw new Error('Guest plugin options need an absolute OpenChamber data dir');
  return join(dataDir, filename);
}
export const guestPluginOptionsPersistPathFromExtensions = (path: string) => join(dirname(path), filename);
const invalidStore = () => new Error('Invalid guest plugin options store');
export async function readGuestPluginOptionsStore(file: string): Promise<Store> {
  let text: string;
  try { text = await readFile(file, 'utf8'); }
  catch (error) {
    if (error instanceof Error && hasErrorCode(error) && error.code === 'ENOENT') {
      return { guests: {}, secrets: {}, pendingSecretDeletions: [] };
    }
    throw error;
  }
  try {
    const parsed = schema.parse(JSON.parse(text.replace(/^\uFEFF/, '').trim()));
    return { guests: parsed.guests, secrets: parsed.secrets ?? {}, pendingSecretDeletions: distinct(parsed.pendingSecretDeletions ?? []) };
  } catch { throw invalidStore(); }
}
let sequence = 0;
const queue = new Map<string, Promise<void>>();
function locked<T>(file: string, run: () => Promise<T>) {
  const result = (queue.get(file) ?? Promise.resolve()).then(() => withSourceControlFileLock(`${file}.lock`, run));
  const done = result.then(() => undefined, () => undefined).finally(() => {
    if (queue.get(file) === done) queue.delete(file);
  });
  queue.set(file, done);
  return result;
}
async function save(file: string, { guests, secrets, pendingSecretDeletions }: Store) {
  const parsed = schema.safeParse({ guests, ...(Object.keys(secrets).length && { secrets }),
    ...(pendingSecretDeletions.length && { pendingSecretDeletions: distinct(pendingSecretDeletions) }) });
  if (!parsed.success) throw invalidStore();
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${++sequence}`;
  try {
    await writeFile(temp, `${JSON.stringify(parsed.data, null, 2)}\n`, { flag: 'wx', encoding: 'utf8', mode: 0o600 });
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
}
const known = new Map<string, Set<string>>();
export const rememberGuestPluginSecretKeys: typeof API.rememberGuestPluginSecretKeys = (name, keys) => {
  if (keys.length) known.set(name, new Set([...(known.get(name) ?? []), ...keys]));
};
export const guestPluginSecretKeys: typeof API.guestPluginSecretKeys = name => known.get(name);
export const hasGuestPluginSecrets = () => known.size > 0;
export const resolveEffectivePluginOptions: typeof API.resolveEffectivePluginOptions = (guest, stored) => {
  const fields = resolveOpenCodePluginOptionFields(guest.opencodePlugin);
  return effective(new Map(fields.map(item => [item.id, item])), stored,
    GUEST_OPENCODE_PLUGIN_OPTION_SUBSTITUTION, resolveOpenCodePluginDefaults(fields));
};
function declared(guest: Guest) {
  return new Set(resolveOpenCodePluginOptionFields(guest.opencodePlugin).filter(field => field.secret === true).map(field => field.id));
}
function versions(store: Store, guest: Guest) {
  const previous = store.secrets[guest.id];
  const installationId = identifier.safeParse(guest.storageId).data ?? previous?.installationId;
  const keys = declared(guest);
  const fields = new Map<string, string>();
  const cleanup: PluginSecretKey[] = [];
  if (previous) {
    for (const [fieldId, version] of Object.entries(previous.fields)) {
      if (previous.installationId === installationId && keys.has(fieldId)) fields.set(fieldId, version);
      else cleanup.push({ guestId: guest.id, installationId: previous.installationId, fieldId, version });
    }
  }
  return { fields, cleanup, installationId, active: previous?.installationId === installationId && !!previous, keys };
}
function storage(vault: PluginSecretVault, fields: Map<string, string>) {
  if (vault.reason === 'invalid-credential') return 'locked';
  if (!vault.available) return 'unavailable';
  for (const value of fields.values()) if (!acceptsSecretVersion(vault, value)) return 'locked';
  return vault.versionPrefix ? 'mounted' : 'system';
}
async function project(guest: Guest, store: Store, vault: PluginSecretVault, include: boolean) {
  const { fields, keys, installationId, active } = versions(store, guest);
  const result: API.GuestPluginOptionsSnapshot = {
    options: resolveEffectivePluginOptions(guest, store.guests[guest.id]), secretsSet: [...fields.keys()],
  };
  if (keys.size && include) result.secretStorage = storage(vault, fields);
  if (active && installationId && vault.versionPrefix) {
    const missing = await unreadableMountedFields(vault, guest.id, installationId, fields);
    if (missing.length) {
      result.secretsSet = result.secretsSet.filter(key => !missing.includes(key));
      if (include) result.unreadableSecrets = missing;
    }
  }
  return result;
}
export const readGuestPluginOptions: typeof API.readGuestPluginOptions = async (guest, file, provided, include = false) => {
  const vault = vaultAt(file, provided);
  return project(guest, await readGuestPluginOptionsStore(file), vault, include);
};
export const readGuestPluginSecretOptions: typeof API.readGuestPluginSecretOptions = async (guest, folder, file, provided) => {
  const result: API.GuestPluginSecretOptions = { markers: {}, binding: null };
  if (!declared(guest).size) return result;
  const { fields, installationId } = versions(await readGuestPluginOptionsStore(file), guest);
  if (!fields.size || !installationId) return result;
  result.binding = { directory: resolve(folder), guestId: guest.id, installationId, fields: Object.fromEntries(fields) };
  const vault = vaultAt(file, provided);
  for (const [name, version] of fields) if (acceptsSecretVersion(vault, version)) result.markers[name] = createPluginSecretMarker();
  return result;
};
async function flush(file: string, store: Store, vault: PluginSecretVault, keys = store.pendingSecretDeletions) {
  if (!vault.available || !keys.length) return;
  const done = new Set<string>();
  const failures: string[] = [];
  for (const item of distinct(keys)) {
    if (!acceptsSecretVersion(vault, item.version)) continue;
    try {
      await vault.delete({ ...item });
      done.add(keyOf(item));
    } catch (error) {
      failures.push(`${item.guestId}/${item.fieldId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length) console.warn(`[guests] Could not clean up ${failures.length} pending OpenCode plugin secret(s): ${failures.join('; ')}`);
  const remaining = store.pendingSecretDeletions.filter(item => !done.has(keyOf(item)));
  if (remaining.length !== store.pendingSecretDeletions.length) await save(file, { ...store, pendingSecretDeletions: remaining });
}
async function cleanup(file: string, store: Store, vault: PluginSecretVault, staged?: PluginSecretKey[]) {
  try { await flush(file, store, vault, staged); }
  catch (error) {
    const label = staged ? 'clean up staged OpenCode plugin secrets' : 'finish OpenCode plugin secret cleanup';
    console.warn(`[guests] Could not ${label}:`, error instanceof Error ? error.message : error);
  }
}
export const flushPendingGuestPluginSecretDeletions: typeof API.flushPendingGuestPluginSecretDeletions = async (file, provided) => {
  const vault = vaultAt(file, provided);
  if (!vault.available || !(await readGuestPluginOptionsStore(file)).pendingSecretDeletions.length) return;
  await locked(file, async () => flush(file, await readGuestPluginOptionsStore(file), vault));
};
const unavailable = (message: string) => ({ ok: false, error: 'vault-unavailable', message } as const);
const invalid = (message: string) => ({ ok: false, error: 'invalid-options', message } as const);
export const updateGuestPluginOptions: typeof API.updateGuestPluginOptions = async ({
  guest, update, persistPath: file, vault: provided, includeStorage = false, supportsSecrets = true,
}) => {
  const parsed = openCodePluginOptionsSetPayloadSchema.safeParse(update);
  if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? 'Invalid OpenCode plugin options update.');
  const fields = new Map(resolveOpenCodePluginOptionFields(guest.opencodePlugin).map(field => [field.id, field]));
  const issue = validate(fields, parsed.data, GUEST_OPENCODE_PLUGIN_OPTION_SUBSTITUTION);
  if (issue) return invalid(issue);
  const vault = vaultAt(file, provided);
  const actions = new Map<string, string>();
  changes(fields, parsed.data, actions, undefined);
  const writes = [...actions.values()].some(Boolean);
  if (writes && !supportsSecrets) return unavailable('Plugin secrets require the bundled OpenCode server.');
  if (writes && !vault.available) return unavailable('Protected secret storage is not available on this server.');
  try {
    return await locked<API.UpdateGuestPluginOptionsResult>(file, async () => {
      const store = await readGuestPluginOptionsStore(file);
      const options = changes(fields, parsed.data, actions, store.guests[guest.id]);
      if (!isOpenCodePluginOptionsObject(options) || !isOpenCodePluginOptionsObject(resolveEffectivePluginOptions(guest, options))) {
        return invalid(`Plugin options exceed ${GUEST_OPENCODE_PLUGIN_OPTIONS_MAX} keys or ${GUEST_OPENCODE_PLUGIN_OPTIONS_BYTES_MAX} bytes.`);
      }
      const active = versions(store, guest);
      const installationId = active.installationId ?? (writes ? `inst-${randomUUID()}` : null);
      if (writes && storage(vault, active.fields) === 'locked') {
        return unavailable('Restore the original plugin secret storage before replacing secrets.');
      }
      const retire = [...store.pendingSecretDeletions, ...active.cleanup];
      const staged: Array<{ key: PluginSecretKey; value: string }> = [];
      if (installationId) {
        for (const [fieldId, value] of actions) {
          const previous = active.fields.get(fieldId);
          const key = { guestId: guest.id, installationId, fieldId };
          if (previous !== undefined) retire.push({ ...key, version: previous });
          if (!value) { active.fields.delete(fieldId); continue; }
          const version = `${vault.versionPrefix ?? ''}${randomUUID()}`;
          staged.push({ key: { ...key, version }, value });
          active.fields.set(fieldId, version);
        }
      }
      if (staged.length) {
        const intents = staged.map(item => item.key);
        const journal = { ...store, pendingSecretDeletions: distinct([...store.pendingSecretDeletions, ...intents]) };
        await save(file, journal);
        try { for (const item of staged) await vault.set({ ...item.key }, item.value); }
        catch (error) {
          await cleanup(file, journal, vault, intents);
          return unavailable(error instanceof Error ? error.message : String(error));
        }
      }
      store.pendingSecretDeletions = distinct(retire.filter(item => item.guestId !== guest.id ||
        item.installationId !== installationId || item.version !== active.fields.get(item.fieldId)));
      if (installationId && active.fields.size) store.secrets[guest.id] = { installationId, fields: Object.fromEntries(active.fields) };
      else delete store.secrets[guest.id];
      if (Object.keys(options).length) store.guests[guest.id] = options;
      else delete store.guests[guest.id];
      await save(file, store);
      await cleanup(file, store, vault);
      return { ok: true, projected: await project(guest, store, vault, includeStorage) };
    });
  } catch (error) {
    if (error instanceof PluginSecretStorageError) return unavailable(error.message);
    throw error;
  }
};
export const forgetGuestPluginOptions: typeof API.forgetGuestPluginOptions = (id, file, provided) => locked(file, async () => {
  const vault = vaultAt(file, provided);
  const store = await readGuestPluginOptionsStore(file);
  const prior = store.secrets[id];
  if (prior) {
    for (const [fieldId, version] of Object.entries(prior.fields)) {
      store.pendingSecretDeletions.push({ guestId: id, installationId: prior.installationId, fieldId, version });
    }
    store.pendingSecretDeletions = distinct(store.pendingSecretDeletions);
    delete store.secrets[id];
  }
  await rm(join(dirname(file), 'guest-plugin-secrets', id), { recursive: true, force: true });
  if (prior || id in store.guests) {
    delete store.guests[id];
    await save(file, store);
    if (vault.available && store.pendingSecretDeletions.length) await readGuestPluginOptionsStore(file);
  }
  await cleanup(file, store, vault);
  const root = dataRoot(file);
  const bindings = await readPluginSecretBindings(root);
  const remaining = bindings.filter(item => item.guestId !== id);
  if (remaining.length !== bindings.length) await writePluginSecretBindings(root, remaining);
});
export const createGuestPluginOptionsAccess: typeof API.createGuestPluginOptionsAccess = (persistPath, refresh, changed, options = {}) => ({
  get: guest => readGuestPluginOptions(guest, persistPath, options.vault),
  async set(guest, update) {
    const result = await updateGuestPluginOptions({ guest, update, persistPath, vault: options.vault,
      supportsSecrets: options.supportsSecrets?.() ?? true });
    if (!result.ok) return result;
    const { updated } = await refresh();
    changed(guest.id);
    return { ok: true, ...result.projected, applied: updated };
  },
});
