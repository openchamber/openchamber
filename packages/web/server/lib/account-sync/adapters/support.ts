import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { logicalKey, logicalKeyComponents, type JsonObject, type JsonValue } from '@openchamber/account-core';
import type { z } from 'zod';

import { createFolderChangeWatch } from '../../fs/folder-change-watch.js';
import type { ApplyOp, ApplyResult, DirtyHint, ItemBody, Listing, SyncAdapter, UploadMode } from '../contracts.js';

export const JSON_CONTENT_TYPE = 'application/json';
export const FILE_CONTENT_TYPE = 'application/octet-stream';
export const MAX_ITEM_BYTES = 5 * 1000 * 1000;

const sortedJson = (value: JsonValue): JsonValue => {
  if (Array.isArray(value)) return value.map(sortedJson);
  if (value !== null && Object.prototype.toString.call(value) === '[object Object]') {
    const out: JsonObject = Object.create(null);
    for (const key of Object.keys(value).sort()) {
      const child = Object.getOwnPropertyDescriptor(value, key)?.value;
      Object.defineProperty(out, key, { value: sortedJson(child), enumerable: true, writable: true, configurable: true });
    }
    return out;
  }
  return value;
};

export const canonicalJsonText = (value: JsonValue): string => JSON.stringify(sortedJson(value));

export const jsonItem = (value: JsonValue, meta: JsonObject = {}): ItemBody => ({
  body: new Uint8Array(Buffer.from(canonicalJsonText(value), 'utf8')),
  contentType: JSON_CONTENT_TYPE,
  meta,
});

export const parseJsonItem = <Schema extends z.ZodType>(item: ItemBody, schema: Schema): z.output<Schema> =>
  schema.parse(JSON.parse(Buffer.from(item.body).toString('utf8')));

export const revisionOf = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('base64url');

export const fileItem = (bytes: Uint8Array, meta: JsonObject = {}): ItemBody => ({ body: bytes, contentType: FILE_CONTENT_TYPE, meta });

export const createLock = () => {
  let tail: Promise<void> = Promise.resolve();
  return <Result>(task: () => Promise<Result>): Promise<Result> => {
    const run = tail.then(task, task);
    tail = run.then(() => undefined, () => undefined);
    return run;
  };
};

const isMissing = (error: Error) => 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');

export const readOptionalFile = async (file: string): Promise<Uint8Array | null> => {
  try {
    return new Uint8Array(await fs.readFile(file));
  } catch (error) {
    if (error instanceof Error && isMissing(error)) return null;
    throw error;
  }
};

export const writeUserFile = async (file: string, bytes: Uint8Array, executable: boolean): Promise<void> => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp-${process.pid}-${createHash('sha256').update(String(Math.random())).digest('hex').slice(0, 8)}`;
  const handle = await fs.open(temporary, 'wx', executable ? 0o755 : 0o644);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(temporary, file).catch(async (error: Error) => {
    await fs.rm(temporary, { force: true });
    throw error;
  });
};

export const watchFolder = (root: string, markDirty: (hint?: DirtyHint) => void, fingerprint: () => Promise<string>, pollMs = 1000) => {
  const watch = createFolderChangeWatch({ root, recursive: true, pollMs, fingerprint, onChange: () => markDirty() });
  return () => watch.stop();
};

export type FileTreeOptions = {
  namespace: string;
  root: string;
  upload?: UploadMode;
  scope?: string;
  include: (relativePath: string) => boolean;
  keyPrefix?: string[];
};

const walk = async (root: string, relative = ''): Promise<string[]> => {
  let entries;
  try {
    entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && isMissing(error)) return [];
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name.includes('.tmp-')) continue;
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await walk(root, child));
    else if (entry.isFile()) files.push(child);
  }
  return files;
};

export const createFileTreeAdapter = (options: FileTreeOptions): SyncAdapter => {
  const scope = options.scope ?? 'global';
  const prefix = options.keyPrefix ?? [];
  const lock = createLock();
  const relativeOf = (key: string) => logicalKeyComponents(key).slice(prefix.length).join('/');
  const fileOf = (key: string) => path.join(options.root, ...relativeOf(key).split('/'));
  const fingerprintTree = async () => {
    const parts: string[] = [];
    for (const file of await walk(options.root)) {
      const stat = await fs.stat(path.join(options.root, file)).catch(() => null);
      if (stat) parts.push(`${file}:${stat.mtimeMs}:${stat.size}`);
    }
    return parts.join('\n');
  };

  return {
    namespace: options.namespace,
    schemaVersion: 1,
    upload: options.upload ?? { mode: 'debounce', ms: 5000 },
    keepBase: 'body',
    compress: true,
    pad: false,
    available: () => ({ ok: true }),
    scopeOf: () => scope,
    async list(): Promise<Listing> {
      const items = [];
      for (const file of await walk(options.root)) {
        if (!options.include(file)) continue;
        const stat = await fs.stat(path.join(options.root, file));
        if (stat.size > MAX_ITEM_BYTES) continue;
        items.push({ key: logicalKey(...prefix, ...file.split('/')), scope, fingerprint: `${stat.mtimeMs}:${stat.size}` });
      }
      return { scopes: [{ id: scope, complete: true }], items };
    },
    async read(key) {
      const bytes = await readOptionalFile(fileOf(key));
      if (!bytes) throw new Error(`${relativeOf(key)} disappeared`);
      const stat = await fs.stat(fileOf(key));
      return { item: fileItem(bytes, (stat.mode & 0o111) !== 0 ? { executable: true } : {}), revision: revisionOf(bytes) };
    },
    apply: (ops: ApplyOp[]) => lock(async () => {
      const results: ApplyResult[] = [];
      for (const op of ops) {
        const relative = relativeOf(op.key);
        if (!options.include(relative) || relative.split('/').some((part) => part === '..' || part === '' || part.startsWith('.'))) {
          results.push({ key: op.key, result: 'rejected', reason: 'not a file this kind syncs' });
          continue;
        }
        const current = await readOptionalFile(fileOf(op.key));
        if ((current ? revisionOf(current) : null) !== op.expectedRevision) {
          results.push({ key: op.key, result: 'changed' });
          continue;
        }
        if (op.type === 'put') {
          await writeUserFile(fileOf(op.key), op.item.body, op.item.meta.executable === true);
          results.push({ key: op.key, result: 'applied', revision: revisionOf(op.item.body) });
        } else {
          await fs.rm(fileOf(op.key), { force: true });
          results.push({ key: op.key, result: 'applied', revision: null });
        }
      }
      return results;
    }),
    watch: (markDirty) => watchFolder(options.root, markDirty, fingerprintTree),
    async snapshot(dir) {
      await fs.cp(options.root, dir, { recursive: true }).catch((error: Error) => {
        if (!isMissing(error)) throw error;
      });
    },
    titleOf: (key) => relativeOf(key),
  };
};
