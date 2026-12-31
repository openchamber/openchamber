import type { z } from 'zod';
import { binding } from './native.js';
import { isMissingFileError } from './lib/shared/file-errors.js';
import { pageSnapshot, parseStoredJson } from './lib/share-pages/json-file.js';
import type { ShareStoreOptions } from './lib/share-pages/contracts.js';

type Page = { id: string; createdAt: number; archivedAt?: number | null | undefined };
type Files<T extends Page> = {
  schema: z.ZodType<T>;
  folder: 'received-pages' | 'share-pages';
  order: (a: T, b: T) => number;
  sealed?: (entry: T) => string[];
};
const oldest = binding<<T extends Page>(pages: T[], saved: T, incoming: boolean, order: Files<T>['order']) => T[]>('account.prunePages');
export function pageFiles<T extends Page>({ fsPromises: fs, dataDir, path, now = Date.now }: ShareStoreOptions,
  { schema, folder, order, sealed }: Files<T>) {
  const directory = path.join(dataDir, folder);
  const incoming = folder === 'received-pages';
  const cache = new Map<string, T>();
  const file = (id: string, suffix: string) => path.join(directory, `${id}.${suffix}`);
  const blob = (id: string, key: string) => file(id, `${key.replace(/[^A-Za-z0-9_-]/g, '')}.sealed`);
  let loading: Promise<void> | undefined;
  let tail = Promise.resolve();
  function enqueue(operation: () => Promise<void>) {
    const result = tail.then(operation);
    tail = result.catch(() => undefined);
    return result;
  }
  async function restore() {
    let names;
    try { names = await fs.readdir(directory); }
    catch (error) {
      if (isMissingFileError(error)) return;
      throw error;
    }
    for (const name of names) {
      if (!name.endsWith('.json') || (!incoming && !name.startsWith('sp_'))) continue;
      const source = path.join(directory, name);
      const parsed = parseStoredJson(await fs.readFile(source, 'utf8'), schema);
      if (parsed.success) cache.set(parsed.data.id, parsed.data);
      else {
        const backup = `${source}.corrupt-${now()}`;
        await fs.rename(source, backup).catch(() => undefined);
        console.warn(`[${folder}] ${incoming ? 'record' : 'group file'} ${name} was unreadable and moved to ${backup}`);
      }
    }
  }
  function load() {
    loading ??= restore().catch(error => { loading = undefined; throw error; });
    return loading;
  }
  async function publish(target: string, content: string | Uint8Array) {
    const temp = `${target}.${process.pid}.tmp`;
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    await fs.writeFile(temp, content, content instanceof Uint8Array ? { mode: 0o600 } : { encoding: 'utf8', mode: 0o600 });
    await fs.rename(temp, target);
  }
  async function erase(id: string) {
    cache.delete(id);
    await fs.rm(file(id, 'json'), { force: true });
    await fs.rm(file(id, 'html'), { force: true });
  }
  async function prune(saved: T) {
    for (const entry of oldest([...cache.values()], saved, incoming, order)) {
      await erase(entry.id);
      for (const key of sealed?.(entry) ?? []) await fs.rm(blob(entry.id, key), { force: true });
    }
  }
  const shared = {
    load,
    async save(entry: T, archive?: { archivedAt: number | null }) {
      const snapshot = pageSnapshot(schema.parse(entry));
      await load();
      return enqueue(async () => {
        if (archive && cache.get(entry.id) !== entry) throw new Error(`The ${incoming ? 'received' : 'shared'} page is no longer available`);
        await publish(file(entry.id, 'json'), snapshot(archive ? archive.archivedAt : entry.archivedAt));
        if (archive) entry.archivedAt = archive.archivedAt;
        cache.set(entry.id, entry);
        await prune(entry).catch(error => {
          console.warn(`[${folder}] failed to prune ${incoming ? 'records' : 'groups'}:`, error?.message ?? error);
        });
      });
    },
    async saveDocument(id: string, html: string) {
      await load();
      return enqueue(() => publish(file(id, 'html'), html));
    },
    async readDocument(id: string) {
      try { return await fs.readFile(file(id, 'html'), 'utf8'); }
      catch (error) {
        if (isMissingFileError(error)) return null;
        throw error;
      }
    },
    async get(id: string) { await load(); return cache.get(id) ?? null; },
    async list() { await load(); return [...cache.values()]; },
  };
  return {
    shared,
    async remove(id: string) { await load(); return enqueue(() => erase(id)); },
    async saveSealed(id: string, key: string, data: Uint8Array) {
      await load();
      return enqueue(() => publish(blob(id, key), data));
    },
    async readSealed(id: string, key: string) {
      try { return new Uint8Array(await fs.readFile(blob(id, key))); }
      catch (error) {
        if (isMissingFileError(error)) return null;
        throw error;
      }
    },
    removeSealed: (id: string, key: string) => enqueue(() => fs.rm(blob(id, key), { force: true })),
  };
}
