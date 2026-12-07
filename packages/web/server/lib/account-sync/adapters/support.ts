import { createHash, randomUUID } from 'node:crypto';
import fileSystem from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { logicalKey, logicalKeyComponents, type JsonObject, type JsonValue } from '@openchamber/account-core';
import type { z } from 'zod';

import { createFolderChangeWatch } from '../../fs/folder-change-watch.js';
import type { ApplyOp, ApplyResult, DirtyHint, ItemBody, Listing, SyncAdapter, UploadMode } from '../contracts.js';
import { writeFileDurable } from '../state-store.js';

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

const isMissing = (error: Error) => 'code' in error && error.code === 'ENOENT';

export const fileStamp = async (file: string): Promise<string> => {
  try {
    const stat = await fs.stat(file);
    return `${stat.ino}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
  } catch (error) {
    if (error instanceof Error && isMissing(error)) return '';
    throw error;
  }
};

export const readOptionalFile = async (file: string): Promise<Uint8Array | null> => {
  try {
    return new Uint8Array(await fs.readFile(file));
  } catch (error) {
    if (error instanceof Error && isMissing(error)) return null;
    throw error;
  }
};

export const writeUserFile = (file: string, bytes: Uint8Array, executable: boolean, existingMode?: number): void => {
  fileSystem.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp-${randomUUID()}`;
  const mode = existingMode === undefined ? executable ? 0o755 : 0o644
    : executable ? (existingMode & 0o777) | 0o100 : existingMode & 0o666;
  const fd = fileSystem.openSync(temporary, 'wx', mode);
  try {
    try {
      fileSystem.writeFileSync(fd, bytes);
      if (existingMode !== undefined && process.platform !== 'win32') fileSystem.fchmodSync(fd, mode);
      fileSystem.fsyncSync(fd);
    } finally {
      fileSystem.closeSync(fd);
    }
    fileSystem.renameSync(temporary, file);
  } finally {
    fileSystem.rmSync(temporary, { force: true });
  }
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
  alternateRoots?: string[];
};

export const safeFileComponent = (part: string) =>
  part.length > 0 && !part.startsWith('.') && !/[\\/\0:<>"|?*]/.test(part) && !/[. ]$/.test(part)
  && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part);

const walk = async (root: string, visit: (name: string, kind: 'link' | 'file') => void, relative = ''): Promise<void> => {
  const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  for (const entry of entries) {
    if (!safeFileComponent(entry.name) || entry.name.includes('.tmp-')) continue;
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) await walk(root, visit, child);
    else if (entry.isFile()) visit(child, 'file');
    else visit(child, 'link');
  }
};

export const createFileTreeAdapter = (options: FileTreeOptions): SyncAdapter => {
  const scope = options.scope ?? 'global';
  const prefix = options.keyPrefix ?? [];
  const lock = createLock();
  const roots = [options.root, ...(options.alternateRoots ?? [])];
  const relativeOf = (key: string) => {
    const components = logicalKeyComponents(key);
    const files = components.slice(prefix.length);
    if (logicalKey(...components) !== key || !prefix.every((part, index) => components[index] === part)
      || files.length === 0 || !files.every(safeFileComponent) || !options.include(files.join('/'))) return null;
    return files.join('/');
  };
  const statOf = (file: string) => fs.lstat(file).catch((error: Error) => {
    if (isMissing(error)) return null;
    throw error;
  });
  const targetsOf = (relative: string) => {
    const targets = [];
    for (const root of roots) {
      let file = root;
      const parts = relative.split('/');
      for (const part of parts) {
        const stat = fileSystem.lstatSync(file, { throwIfNoEntry: false });
        if (stat && !stat.isDirectory()) throw new Error('Sync path is not a directory');
        const candidate = path.join(file, part);
        if (stat && Buffer.byteLength(part) !== part.length && !fileSystem.lstatSync(candidate, { throwIfNoEntry: false })) {
          const names = fileSystem.readdirSync(file).filter((name) => name.normalize('NFC') === part);
          if (names.length > 1) throw new Error('Several files share a normalized sync name');
          file = path.join(file, names[0] ?? part);
        } else file = candidate;
      }
      const stat = fileSystem.lstatSync(file, { throwIfNoEntry: false });
      if (stat && !stat.isFile()) throw new Error('Sync path is not a regular file');
      if (stat) targets.push({ file, stat });
    }
    return targets;
  };
  const scan = async () => {
    const items = new Map<string, Listing['items'][number]>();
    let complete = true;
    for (const root of roots) {
      const rootStat = await statOf(root);
      if (rootStat && !rootStat.isDirectory()) throw new Error('Sync folder is not a directory');
      if (!rootStat) continue;
      const files: string[] = [];
      await walk(root, (file, kind) => {
        if (kind === 'link') complete = false;
        else if (options.include(file)) files.push(file);
      });
      for (const file of files) {
        const key = logicalKey(...prefix, ...file.split('/'));
        if (items.has(key)) continue;
        const stat = await fs.lstat(path.join(root, file));
        if (!stat.isFile()) throw new Error('Sync file changed during listing');
        items.set(key, { key, scope, fingerprint: `${root}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}:${stat.mode}` });
      }
    }
    return { scopes: [{ id: scope, complete }], items: [...items.values()] };
  };
  const snapshotFile = (bytes: Uint8Array, mode: number) => {
    const executable = process.platform !== 'win32' && (mode & 0o111) !== 0;
    return { item: fileItem(bytes, executable ? { executable: true } : {}), revision: revisionOf(`${revisionOf(bytes)}:${executable}`) };
  };
  const readSnapshot = async (target: ReturnType<typeof targetsOf>[number]) => {
    const handle = await fs.open(target.file, fileSystem.constants.O_RDONLY | (fileSystem.constants.O_NOFOLLOW ?? 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) throw new Error('Sync path is not a regular file');
      if (stat.size <= MAX_ITEM_BYTES) return snapshotFile(await handle.readFile(), stat.mode);
      const bytes = Buffer.alloc(MAX_ITEM_BYTES + 1);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
      if (bytesRead !== bytes.length) throw new Error('Over-limit file changed during the sync read');
      return snapshotFile(bytes, stat.mode);
    } finally {
      await handle.close();
    }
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
    list: scan,
    async read(key) {
      const relative = relativeOf(key);
      const target = relative && targetsOf(relative)[0];
      if (!target) throw new Error(`${key} disappeared`);
      return readSnapshot(target);
    },
    apply: (ops: ApplyOp[]) => lock(async () => {
      const results: ApplyResult[] = [];
      for (const op of ops) {
        const relative = relativeOf(op.key);
        if (!relative || op.scope !== scope) {
          results.push({ key: op.key, result: 'rejected', reason: 'not a file this kind syncs' });
          continue;
        }
        const targets = targetsOf(relative);
        const current = targets[0];
        if (current && current.stat.size > MAX_ITEM_BYTES) {
          results.push({ key: op.key, result: 'deferred', reason: 'Local file exceeds the sync size limit' });
          continue;
        }
        const snapshot = current ? snapshotFile(fileSystem.readFileSync(current.file), current.stat.mode) : null;
        if ((snapshot?.revision ?? null) !== op.expectedRevision) {
          results.push({ key: op.key, result: 'changed' });
          continue;
        }
        if (op.type === 'put') {
          const executable = op.item.meta.executable === true;
          if (executable && process.platform === 'win32') {
            results.push({ key: op.key, result: 'deferred', reason: 'Executable file permissions are unavailable on this machine' });
            continue;
          }
          writeUserFile(current?.file ?? path.join(options.root, relative), op.item.body, executable, current?.stat.mode);
          results.push({ key: op.key, result: 'applied', revision: revisionOf(`${revisionOf(op.item.body)}:${executable}`) });
        } else if (targets.length > 1) {
          results.push({ key: op.key, result: 'deferred', reason: 'A second local file has the same logical key' });
        } else {
          if (current) fileSystem.unlinkSync(current.file);
          results.push({ key: op.key, result: 'applied', revision: null });
        }
      }
      return results;
    }),
    watch(markDirty) {
      const fingerprint = async () => JSON.stringify(await scan());
      const stops = roots.map((root) => watchFolder(root, markDirty, fingerprint));
      return () => { for (const stop of stops) stop(); };
    },
    async snapshot(dir) {
      for (const entry of (await scan()).items) {
        const relative = relativeOf(entry.key);
        const target = relative && targetsOf(relative)[0];
        if (!target || !relative) throw new Error('Sync file disappeared during backup');
        if (target.stat.size <= MAX_ITEM_BYTES) await writeFileDurable(path.join(dir, relative), await fs.readFile(target.file));
      }
    },
    titleOf: (key) => relativeOf(key) ?? key,
  };
};
