import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { z } from 'zod';

const limit = 1024;
export async function readSpaceSettingFile<T>(path: string, schema: z.ZodType<T>) {
  try {
    const entry = await lstat(path);
    if (!entry.isFile() || entry.size > limit) return null;
    const result = schema.safeParse(JSON.parse(await readFile(path, 'utf8')));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export async function writeSpaceSettingFile<T>(path: string, value: T, schema: z.ZodType<T>) {
  const data = Buffer.from(`${JSON.stringify(schema.parse(value))}\n`);
  if (data.length > limit) throw new Error('Space setting exceeds 1 KiB');
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, data, { mode: 0o600, flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
