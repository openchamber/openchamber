import type nodeFsPromises from 'node:fs/promises';

import { decodeText, detectTextEncoding, encodeText, resolveWriteEncoding, type TextEncoding } from './text-encoding.js';

type FsPromises = typeof nodeFsPromises;

export class DanglingLinkError extends Error {}

export class FileExistsError extends Error {}

const hasErrorCode = (value: unknown): value is { code?: unknown } => (
  value !== null && value !== undefined && 'code' in Object(value)
);

const overwriteOpenFile = async (handle: Awaited<ReturnType<FsPromises['open']>>, data: Buffer) => {
  try {
    await handle.writeFile(data);
    await handle.truncate(data.length);
  } finally {
    await handle.close();
  }
};

const createFile = async (fsPromises: FsPromises, filePath: string, data: Buffer) => {
  try {
    await fsPromises.writeFile(filePath, data, { flag: 'wx' });
  } catch (error) {
    if (!hasErrorCode(error) || error.code !== 'EEXIST') throw error;
    if ((await fsPromises.lstat(filePath)).isSymbolicLink()) throw new DanglingLinkError(filePath);
    await overwriteOpenFile(await fsPromises.open(filePath, 'r+'), data);
  }
};

const BYTE_ORDER_MARK = '\uFEFF';

const writeInPlace = async (fsPromises: FsPromises, filePath: string, content: string, expectedEncoding?: TextEncoding) => {
  let existing: Buffer | null = null;
  try {
    existing = await fsPromises.readFile(filePath);
  } catch (error) {
    if (!hasErrorCode(error) || error.code !== 'ENOENT') throw error;
  }
  const onDisk = existing ? decodeText(existing, detectTextEncoding(existing)) : null;
  // external: https://encoding.spec.whatwg.org/#utf-8-decode A browser's UTF-8 decode drops a leading byte order mark, so its save comes without the file's mark.
  const text = onDisk?.startsWith(BYTE_ORDER_MARK) && !content.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK + content : content;
  if (onDisk === text) return;
  const data = encodeText(text, resolveWriteEncoding(existing, expectedEncoding));
  let handle: Awaited<ReturnType<FsPromises['open']>>;
  try {
    handle = await fsPromises.open(filePath, 'r+');
  } catch (error) {
    if (!hasErrorCode(error) || error.code !== 'ENOENT') throw error;
    await createFile(fsPromises, filePath, data);
    return;
  }
  await overwriteOpenFile(handle, data);
};

const createNewFile = async (fsPromises: FsPromises, filePath: string) => {
  try {
    await fsPromises.writeFile(filePath, '', { flag: 'wx' });
  } catch (error) {
    if (hasErrorCode(error) && error.code === 'EEXIST') throw new FileExistsError(filePath);
    throw error;
  }
};

export const createKeyedSerializer = () => {
  const pending = new Map<string, Promise<void>>();

  return <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const previous = pending.get(key) ?? Promise.resolve();
    const run = previous.then(task);
    const settled = run.then(() => {}, () => {});
    pending.set(key, settled);
    void settled.then(() => {
      if (pending.get(key) === settled) pending.delete(key);
    });
    return run;
  };
};

export const createTextFileWriter = (fsPromises: FsPromises) => {
  const serialize = createKeyedSerializer();
  return {
    write: (filePath: string, content: string, expectedEncoding?: TextEncoding) => serialize(filePath, () => writeInPlace(fsPromises, filePath, content, expectedEncoding)),
    create: (filePath: string) => serialize(filePath, () => createNewFile(fsPromises, filePath)),
  };
};
