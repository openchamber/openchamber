import type { z } from 'zod';

import { isMissingFileError } from '../shared/file-errors.js';
import type { ShareStoreOptions } from './contracts.js';

export const pageSnapshot = (page: { archivedAt?: number | null | undefined }) => {
  const original = page.archivedAt;
  const snapshot = JSON.stringify(page);
  return (archivedAt: number | null | undefined) => archivedAt === original
    ? snapshot
    : JSON.stringify({ ...JSON.parse(snapshot), archivedAt });
};

export const parseStoredJson = <Schema extends z.ZodType>(raw: string, schema: Schema) => {
  try {
    return schema.safeParse(JSON.parse(raw));
  } catch {
    return schema.safeParse(null);
  }
};

export const createJsonFile = <Schema extends z.ZodType>({ fsPromises, path, dataDir, now = Date.now }: ShareStoreOptions, name: string, schema: Schema, empty: () => z.infer<Schema>) => {
  const directory = path.join(dataDir, 'share-pages');
  const file = path.join(directory, name);
  let data: z.infer<Schema> | null = null;
  let chain: Promise<unknown> = Promise.resolve();

  const load = async (): Promise<z.infer<Schema>> => {
    if (data !== null) return data;
    let raw;
    try {
      raw = await fsPromises.readFile(file, 'utf8');
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
      data = empty();
      return data;
    }
    const parsed = parseStoredJson(raw, schema);
    if (parsed.success) {
      data = parsed.data;
      return parsed.data;
    }
    const aside = `${file}.corrupt-${now()}`;
    await fsPromises.rename(file, aside).catch(() => undefined);
    console.warn(`[share-pages] ${name} was unreadable and moved to ${aside}`);
    data = empty();
    return data;
  };

  const queue = <Result>(task: () => Promise<Result>) => {
    const run = chain.then(task);
    chain = run.catch(() => undefined);
    return run;
  };

  const read = () => queue(async () => structuredClone(await load()));

  const update = <Result>(change: (current: z.infer<Schema>) => Promise<Result> | Result) => queue(async () => {
    const current = await load();
    const next = structuredClone(current);
    const result = await change(next);
    const snapshot = JSON.stringify(schema.parse(next));
    if (snapshot === JSON.stringify(schema.parse(current))) return result;
    await fsPromises.mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = `${file}.${process.pid}.tmp`;
    await fsPromises.writeFile(temporary, snapshot, { encoding: 'utf8', mode: 0o600 });
    await fsPromises.rename(temporary, file);
    data = next;
    return result;
  });

  return { read, update };
};
