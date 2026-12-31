import type { z } from 'zod';
import { isMissingFileError } from '../shared/file-errors.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import type { ShareStoreOptions } from './contracts.js';

export function pageSnapshot(page: { archivedAt?: number | null }) {
  const original = page.archivedAt;
  const saved = JSON.stringify(page);
  return (archivedAt?: number | null) => archivedAt === original ? saved : JSON.stringify({ ...JSON.parse(saved), archivedAt });
}

export function parseStoredJson<Schema extends z.ZodType>(raw: string, schema: Schema) {
  try { return schema.safeParse(JSON.parse(raw)); } catch { return schema.safeParse(null); }
}

export function createJsonFile<Schema extends z.ZodType>(
  { fsPromises: fs, dataDir, path, now = Date.now }: ShareStoreOptions,
  name: string, schema: Schema, empty: () => z.output<Schema>,
) {
  const directory = path.join(dataDir, 'share-pages');
  const file = path.join(directory, name);
  const serialize = createKeyedSerializer();
  let cached: z.output<Schema> | null = null;
  async function load(): Promise<z.output<Schema>> {
    if (cached !== null) return cached;
    let raw;
    try { raw = await fs.readFile(file, 'utf8'); } catch (error) {
      if (!isMissingFileError(error)) throw error;
      cached = empty();
      return cached;
    }
    const parsed = parseStoredJson(raw, schema);
    if (!parsed.success) {
      const backup = `${file}.corrupt-${now()}`;
      await fs.rename(file, backup).catch(() => undefined);
      console.warn(`[share-pages] ${name} was unreadable and moved to ${backup}`);
    }
    cached = parsed.success ? parsed.data : empty();
    return cached;
  }
  return {
    read: () => serialize(file, async () => structuredClone(await load())),
    update<T>(change: (draft: z.output<Schema>) => T | Promise<T>) {
      return serialize(file, async () => {
        const previous = await load();
        const draft = structuredClone(previous);
        const result = await change(draft);
        const contents = JSON.stringify(schema.parse(draft));
        if (contents === JSON.stringify(schema.parse(previous))) return result;
        const temp = `${file}.${process.pid}.tmp`;
        await fs.mkdir(directory, { recursive: true, mode: 0o700 });
        await fs.writeFile(temp, contents, { encoding: 'utf8', mode: 0o600 });
        await fs.rename(temp, file);
        cached = draft;
        return result;
      });
    },
  };
}
