import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { dirname } from 'node:path';
import { binding } from './native.js';
import { publishFileChange } from './lib/shared/file-publication.js';
import { withSourceControlFileLock } from './lib/source-control/file-lock.js';
import { hasSourceControlErrorCode } from './lib/source-control/input-guards.js';
import { normalizeOriginInstance } from './lib/source-control/origin-instance.js';
import { isExtensionProviderId, isProviderId } from './lib/source-control/provider-id.js';
import { normalizeSshUrl } from './lib/source-control/ssh-url.js';
import type { AuthCredential, AuthInstance, AuthStoreOptions, AuthUser } from '../contracts/lib/source-control/auth-storage.js';

type JsonValue = null | boolean | number | string | JsonValue[] | ObjectMap;
interface ObjectMap { [key: string]: JsonValue }
type Records = Record<string, AuthInstance>;
export const validText = binding<(value: unknown) => value is string>('git.authText');
export const authUser = binding<(value: unknown, extension: boolean) => AuthUser>('git.authUser');
export const credential = binding<(row: unknown, origin: string, github: boolean, extension: boolean) => AuthCredential>('git.authCredential');
const instance = binding<(value: unknown, ssh: boolean) => AuthInstance>('git.authInstance');
const stored = binding<(item: AuthInstance, github: boolean) => ObjectMap>('git.authStored');
export const invalid = (cause?: unknown) => Object.assign(new Error('Source control auth storage is invalid', { cause }),
  { code: 'INVALID_SOURCE_CONTROL_AUTH' });
function object(value: unknown): value is ObjectMap {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
const empty = () => ({ version: 3, providers: { gitlab: { instances: {} }, github: { instances: {} } } });

function decode(input: unknown) {
  if (!object(input) || !object(input.providers)) throw invalid();
  const { providers, version } = input;
  if (version === 2) {
    if (Object.keys(providers).length !== 1 || !Object.hasOwn(providers, 'gitlab')) throw invalid();
    providers.github = { instances: {} };
  } else if ((version !== 3 && version !== 4 && version !== 5) || Object.keys(input).length !== 2 ||
    (version === 3 && Object.keys(providers).length !== 2)) throw invalid();
  if (!Object.hasOwn(providers, 'github') || !Object.hasOwn(providers, 'gitlab')) throw invalid();
  for (const [provider, section] of Object.entries(providers)) {
    if (!isProviderId(provider) || !object(section)) throw invalid();
  }
  const parsed = new Map<string, Records>();
  const entries = (provider: string): Records => {
    const known = parsed.get(provider);
    if (known) return known;
    const current = Object.hasOwn(providers, provider) ? providers[provider] : { instances: {} };
    if (!object(current) || Object.keys(current).length !== 1 || !object(current.instances)) throw invalid();
    const records: Records = Object.create(null);
    for (const [name, raw] of Object.entries(current.instances)) {
      try {
        if (provider === 'github' ? !validText(name) :
          normalizeOriginInstance(name, { label: provider, privateHttp: true }) !== name) throw invalid();
        const row = instance(raw, version === 5);
        if (row.sshUrl !== undefined && normalizeSshUrl(row.sshUrl) !== row.sshUrl) throw invalid();
        for (const value of row.credentials) credential(value, name, provider === 'github', isExtensionProviderId(provider));
        records[name] = row;
      } catch (error) { throw invalid(error); }
    }
    parsed.set(provider, records);
    return records;
  };
  entries('gitlab');
  entries('github');
  function serialize() {
    const sections: ObjectMap = Object.create(null);
    let ssh = false;
    for (const name of new Set(['gitlab', 'github', ...Object.keys(providers), ...parsed.keys()])) {
      const records = parsed.get(name);
      const section = records ? { instances: Object.fromEntries(Object.entries(records)
        .map(([key, item]) => [key, stored(item, name === 'github')])) } : providers[name];
      if (!object(section)) throw invalid();
      if (object(section.instances)) {
        const rows = Object.values(section.instances);
        if (!rows.length && name !== 'gitlab' && name !== 'github' && Object.keys(section).length === 1) continue;
        if (rows.some(row => object(row) && row.sshUrl !== undefined)) ssh = true;
      }
      sections[name] = section;
    }
    const format = ssh ? 5 : Object.keys(sections).length > 2 ? 4 : Object.keys(entries('github')).length ? 3 : 2;
    if (format === 2) delete sections.github;
    return `${JSON.stringify({ version: format, providers: sections }, null, 2)}\n`;
  }
  return { entries, serialize, providers };
}
type Document = ReturnType<typeof decode>;
export function authFile({ filePath, fsImpl = fs, lockWaitMs = 2000 }: AuthStoreOptions) {
  let tail = Promise.resolve();
  const locked = <T>(work: () => Promise<T>) => {
    const task = tail.then(() => withSourceControlFileLock(`${filePath}.lock`, work, { fsImpl, waitMs: lockWaitMs }));
    tail = task.then(() => {}, () => {});
    return task;
  };
  async function load() {
    let raw;
    try { raw = await fsImpl.readFile(filePath, 'utf8'); }
    catch (error) {
      if (hasSourceControlErrorCode(error) && error.code === 'ENOENT') return decode(empty());
      throw error;
    }
    let data: unknown;
    try { data = JSON.parse(raw); } catch (error) { throw invalid(error); }
    return decode(data);
  }
  const read = <T>(fn: (doc: Document) => T) => locked(async () => fn(await load()));
  const change = <T>(fn: (doc: Document) => { changed: boolean; value: T }, user = false) => locked(async () => {
    const doc = await load();
    const { changed, value } = fn(doc);
    if (changed) {
      await fsImpl.mkdir(dirname(filePath), { recursive: true });
      const temp = `${filePath}.${randomUUID()}.tmp`;
      try {
        await fsImpl.writeFile(temp, doc.serialize(), { encoding: 'utf8', mode: 0o600 });
        await fsImpl.chmod(temp, 0o600);
        await fsImpl.rename(temp, filePath);
      } catch (error) {
        await fsImpl.rm(temp, { force: true }).catch(() => {});
        throw error;
      }
      publishFileChange(filePath, user);
    }
    return value;
  });
  return { read, change };
}
