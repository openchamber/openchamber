import type fs from 'node:fs/promises';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { decodeDetectedText, encodeText, resolveWriteEncoding, type TextEncoding } from './text-encoding.js';

export class DanglingLinkError extends Error {}
export class FileExistsError extends Error {}

function is(error: unknown, code: string) {
  return error != null && Object(error).code === code;
}

export function createTextFileWriter(files: typeof fs) {
  const enqueue = createKeyedSerializer<string>();
  const create = (file: string) => enqueue(file, async () => {
    try { await files.writeFile(file, '', { flag: 'wx' }); }
    catch (error) {
      if (is(error, 'EEXIST')) throw new FileExistsError(file);
      throw error;
    }
  });
  const write = (file: string, content: string, expected?: TextEncoding) => enqueue(file, async () => {
    const bytes = await files.readFile(file).catch(() => null);
    const current = bytes && decodeDetectedText(bytes);
    const next = current?.startsWith('\uFEFF') && !content.startsWith('\uFEFF') ? '\uFEFF' + content : content;
    if (next === current) return;
    const data = encodeText(next, resolveWriteEncoding(bytes, expected));
    let handle: fs.FileHandle;
    try { handle = await files.open(file, 'r+'); }
    catch (error) {
      if (!is(error, 'ENOENT')) throw error;
      try { return await files.writeFile(file, data, { flag: 'wx' }); }
      catch (conflict) {
        if (!is(conflict, 'EEXIST')) throw conflict;
        if ((await files.lstat(file)).isSymbolicLink()) throw new DanglingLinkError(file);
        handle = await files.open(file, 'r+');
      }
    }
    try {
      await handle.writeFile(data);
      await handle.truncate(data.length);
    } finally { await handle.close(); }
  });
  return { write, create };
}
