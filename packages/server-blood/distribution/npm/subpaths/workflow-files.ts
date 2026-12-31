import type fs from 'node:fs/promises';
import type path from 'node:path';
import { z } from 'zod';

export interface WorkflowFiles {
  fsPromises: Pick<typeof fs, 'readFile' | 'writeFile' | 'rename' | 'mkdir' | 'readdir' | 'rm'>;
  path: Pick<typeof path, 'join'>;
  dataDir: string;
  now?: () => number;
}

export function workflowFiles<T extends { key: string }>(options: WorkflowFiles, name: string, field: string, schema: z.ZodType<T>) {
  const { fsPromises: fs, path, dataDir, now = Date.now } = options;
  const file = path.join(dataDir, `${name}.json`);
  const format = z.object({ version: z.literal(1), [field]: z.array(z.unknown()) });
  let pending = Promise.resolve();
  async function read() {
    const rows = new Map<string, T>();
    const raw = await fs.readFile(file, 'utf8').catch(error => {
      if (error?.code === 'ENOENT') return null;
      throw error;
    });
    if (raw === null) return rows;
    let data: unknown;
    try { data = format.safeParse(JSON.parse(raw)).data?.[field]; } catch { data = undefined; }
    if (!Array.isArray(data)) {
      const target = `${file}.corrupt-${now()}`;
      await fs.rename(file, target).catch(() => undefined);
      console.warn(`[${name}] ${name}.json was unreadable and moved to ${target}`);
      return rows;
    }
    for (const rawRow of data) {
      const row = schema.safeParse(rawRow);
      if (row.success) rows.set(row.data.key, row.data);
    }
    return rows;
  }
  function update<R>(key: string, change: (previous: T | null) => { value?: T; result: R }) {
    const write = pending.then(async () => {
      const rows = await read();
      const { value, result } = change(rows.get(key) ?? null);
      if (value !== undefined) {
        rows.set(field === 'hooks' ? key : value.key, value);
        await fs.mkdir(dataDir, { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        await fs.writeFile(tmp, JSON.stringify({ version: 1, [field]: [...rows.values()] }), { encoding: 'utf8', mode: 0o600 });
        await fs.rename(tmp, file);
      }
      return result;
    });
    pending = write.then(() => undefined, error => console.warn(`[${name}] could not save:`, error instanceof Error ? error.message : error));
    return write;
  }
  return {
    update,
    get: async (key: string) => (await pending.then(read)).get(key) ?? null,
    list: async () => [...(await pending.then(read)).values()],
  };
}
