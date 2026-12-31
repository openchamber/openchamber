import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { binding } from '../../native.js';
import { isPlainObject } from '../shared/guards.js';
import { withSourceControlFileLockSync } from '../source-control/file-lock.js';
import { isExtensionProviderId, isProviderId } from '../source-control/provider-id.js';
import type { GitIdentityState, GitIdentityStoreOptions, PublicGitIdentityProfile, StoredGitIdentityProfile } from '../../../contracts/lib/git/identity-storage.js';

export type * from '../../../contracts/lib/git/identity-storage.js';
const profile = binding<(input: unknown, strict: boolean, expected: string | undefined, plain: typeof isPlainObject,
  provider: typeof isProviderId, extension: typeof isExtensionProviderId) => PublicGitIdentityProfile>('git.profile');
const publicKey = binding<(key: string) => boolean>('git.profileField');
const parse = binding<(data: unknown, plain: typeof isPlainObject) => GitIdentityState | null>('git.profileState');
const file = 'git-identities.json';
const invalid = (cause?: unknown) => Object.assign(new Error('Git identity profile store is invalid', { cause }),
  { code: 'GIT_IDENTITY_STORE_INVALID' });
function state(data: unknown) {
  const parsed = parse(data, isPlainObject);
  if (!parsed) throw invalid();
  return parsed;
}
export const parsePublicGitIdentityProfile = (input: unknown, expectedId?: string) =>
  profile(input, true, expectedId, isPlainObject, isProviderId, isExtensionProviderId);
export const toPublicGitIdentityProfile = (input: StoredGitIdentityProfile) =>
  profile(input, false, undefined, isPlainObject, isProviderId, isExtensionProviderId);

export function createGitIdentityStore({ dataDir, filePath = dataDir ? join(dataDir, file) : undefined,
  legacyFilePath, fsImpl: io = fs, lockWaitMs = 2000 }: GitIdentityStoreOptions = {}) {
  if (typeof filePath !== 'string' || !isAbsolute(filePath) || !Number.isSafeInteger(lockWaitMs) || lockWaitMs < 0 ||
      (legacyFilePath !== undefined && (typeof legacyFilePath !== 'string' || !isAbsolute(legacyFilePath)))) {
    throw new TypeError('Git identity store options are invalid');
  }
  const path = filePath;
  const watchers = new Set<(hint?: { origin: 'user' }) => void>();
  const lock = <T>(fn: () => T, target = path) =>
    withSourceControlFileLockSync(`${target}.lock`, fn, { fsImpl: io, waitMs: lockWaitMs });

  function write(data: unknown, user = false) {
    const checked = state(data);
    io.mkdirSync(dirname(path), { recursive: true });
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      io.writeFileSync(temporary, `${JSON.stringify(checked, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      io.chmodSync(temporary, 0o600);
      io.renameSync(temporary, path);
    } catch (error) {
      try { io.rmSync(temporary, { force: true }); } catch { void 0; }
      throw error;
    }
    for (const notify of watchers) notify(user ? { origin: 'user' } : undefined);
    return checked;
  }
  function load(target: string) {
    let fd;
    try { fd = io.openSync(target, io.constants.O_RDONLY | io.constants.O_NOFOLLOW); }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error) {
        if (error.code === 'ENOENT') return null;
        if (error.code === 'ELOOP') throw invalid(error);
      }
      throw error;
    }
    try {
      const info = io.fstatSync(fd);
      if (!info.isFile()) throw invalid();
      let raw;
      try { raw = JSON.parse(io.readFileSync(fd, 'utf8')); } catch (error) { throw invalid(error); }
      return { data: state(raw), migrate: process.platform !== 'win32' && (info.mode & 0o077) !== 0 };
    } finally { io.closeSync(fd); }
  }
  function read(): StoredGitIdentityProfile[] {
    const current = load(path);
    if (current) {
      if (current.migrate) write(current.data);
      return current.data.profiles;
    }
    if (!legacyFilePath || legacyFilePath === path) return [];
    return lock(() => {
      const legacy = load(legacyFilePath);
      return legacy ? write(legacy.data).profiles : [];
    }, legacyFilePath);
  }
  const missing = (id: string) => new Error(`Profile with ID "${id}" not found`);
  const createProfile = (data: unknown) => lock(() => {
    const input = parsePublicGitIdentityProfile(data);
    const profiles = read();
    if (profiles.length >= 256) throw new Error('Git identity profile limit reached');
    if (profiles.some(row => row.id === input.id)) throw new Error(`Profile with ID "${input.id}" already exists`);
    const created = { ...input, color: input.color || 'keyword', icon: input.icon || 'branch' };
    profiles.push(created);
    write({ profiles }, true);
    return created;
  });
  const updateProfile = (id: string, data: unknown) => lock(() => {
    const input = parsePublicGitIdentityProfile(data, id);
    const profiles = read();
    const index = profiles.findIndex(row => row.id === id);
    const current = profiles[index];
    if (!current) throw missing(id);
    const updated = { ...current, ...input, id };
    profiles[index] = updated;
    write({ profiles }, true);
    return updated;
  });
  const deleteProfile = (id: string) => lock(() => {
    const profiles = read();
    const index = profiles.findIndex(row => row.id === id);
    if (index < 0) throw missing(id);
    profiles.splice(index, 1);
    write({ profiles }, true);
    return true;
  });
  const importProfile = <T>(id: string, change: (row: StoredGitIdentityProfile | null) =>
    { result: T; next?: PublicGitIdentityProfile | null }) => lock(() => {
    const current = read();
    const row = current.find(item => item.id === id) ?? null;
    const { result, next } = change(row);
    if (next !== undefined) {
      const profiles = current.filter(item => item.id !== id);
      if (next) {
        const local = Object.entries(row ?? {}).filter(([key]) => !publicKey(key));
        profiles.push({ ...Object.fromEntries(local), ...parsePublicGitIdentityProfile(next, id) });
      }
      write({ profiles });
    }
    return result;
  });
  return Object.freeze({
    saveProfiles: (data: unknown) => lock(() => write(data)),
    getProfiles: () => lock(read),
    getProfile: (id: unknown) => lock(() => read().find(row => row.id === id) ?? null),
    createProfile, updateProfile, deleteProfile, importProfile,
    subscribeChanges(notify: (hint?: { origin: 'user' }) => void) {
      watchers.add(notify);
      return () => { watchers.delete(notify); };
    },
  });
}
const stores = new Map<string, ReturnType<typeof createGitIdentityStore>>();
export function getGitIdentityStore() {
  const legacy = join(os.homedir(), '.config', 'openchamber', file);
  const path = process.env.OPENCHAMBER_DATA_DIR ? resolve(process.env.OPENCHAMBER_DATA_DIR, file) : legacy;
  const store = stores.get(path) ?? createGitIdentityStore({ filePath: path, legacyFilePath: path === legacy ? undefined : legacy });
  stores.set(path, store);
  return store;
}
export const getProfiles = () => getGitIdentityStore().getProfiles();
export const getProfile = (id: unknown) => getGitIdentityStore().getProfile(id);
export const createProfile = (data: unknown) => getGitIdentityStore().createProfile(data);
export const updateProfile = (id: string, data: unknown) => getGitIdentityStore().updateProfile(id, data);
export const deleteProfile = (id: string) => getGitIdentityStore().deleteProfile(id);
