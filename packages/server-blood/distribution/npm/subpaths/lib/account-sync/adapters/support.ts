import { createHash, randomUUID } from 'node:crypto';
import nodeFs, { type Stats } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { binding } from '../../../native.js';
import { createFolderChangeWatch } from '../../fs/folder-change-watch.js';
import { isMissingFileError } from '../../shared/file-errors.js';
import { createKeyedSerializer } from '../../shared/keyed-serializer.js';
import { writeFileDurable } from '../state-store.js';
import type * as Support from '../../../../contracts/lib/account-sync/adapters/support.js';
import type { ApplyOp, ApplyResult, Listing } from '../../../../contracts/lib/account-sync/contracts.js';

export const MAX_ITEM_BYTES = 5000000;
export const FILE_CONTENT_TYPE = 'application/octet-stream';
export const JSON_CONTENT_TYPE = 'application/json';
export const canonicalJsonText = binding<typeof Support.canonicalJsonText>('account.treeJson');
export const jsonItem: typeof Support.jsonItem = (value, meta = {}) => ({
  body: new TextEncoder().encode(canonicalJsonText(value)), contentType: JSON_CONTENT_TYPE, meta,
});
export const fileItem: typeof Support.fileItem = (body, meta = {}) => ({ body, contentType: FILE_CONTENT_TYPE, meta });
export const parseJsonItem: typeof Support.parseJsonItem = (item, schema) => schema.parse(JSON.parse(Buffer.from(item.body).toString()));
export const revisionOf: typeof Support.revisionOf = input => createHash('sha256').update(input).digest('base64url');
export const createLock: typeof Support.createLock = () => {
  const serialize = createKeyedSerializer();
  return task => serialize('', task);
};
function missing(error: unknown): null {
  if (error instanceof Error && isMissingFileError(error)) return null;
  throw error;
}
export async function fileStamp(file: string) {
  const stat = await fs.stat(file).catch(missing);
  return stat ? `${stat.ino}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}` : '';
}
export async function readOptionalFile(file: string) {
  const bytes = await fs.readFile(file).catch(missing);
  return bytes && Uint8Array.from(bytes);
}
export const writeUserFile: typeof Support.writeUserFile = (file, bytes, executable, existing) => {
  nodeFs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${randomUUID()}`;
  const mode = existing === undefined ? (executable ? 0o755 : 0o644) : executable ? (existing & 0o777) | 0o100 : existing & 0o666;
  const fd = nodeFs.openSync(tmp, 'wx', mode);
  try {
    try {
      nodeFs.writeFileSync(fd, bytes);
      if (existing !== undefined && process.platform !== 'win32') nodeFs.fchmodSync(fd, mode);
      nodeFs.fsyncSync(fd);
    } finally { nodeFs.closeSync(fd); }
    nodeFs.renameSync(tmp, file);
  } finally { nodeFs.rmSync(tmp, { force: true }); }
};
export const watchFolder: typeof Support.watchFolder = (root, markDirty, fingerprint, pollMs = 1000) => {
  const watcher = createFolderChangeWatch({ root, recursive: true, pollMs, fingerprint, onChange: () => markDirty() });
  return () => watcher.stop();
};
export const safeFileComponent = (name: string) => Boolean(name.length) && !/^[.]|[\\/\0:<>"|?*]|[. ]$/.test(name)
  && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name);

type Target = { file: string; stat: Stats };
const relative = binding<(parts: string[], prefix: string[], safe: typeof safeFileComponent) => string | null>('account.treeKey');
const decide = binding<(op: ApplyOp, name: string | null, scope: string, resolve: (name: string) => Target[],
  revision: (target: Target) => string, windows: boolean) => ApplyResult | { current?: Target; executable?: boolean }>('account.treeDisposition');
const lstat = (file: string) => nodeFs.lstatSync(file, { throwIfNoEntry: false });
function target(root: string, name: string): Target[] {
  let file = root;
  for (const part of name.split('/')) {
    const dir = lstat(file);
    if (dir && !dir.isDirectory()) throw new Error('Sync path is not a directory');
    let child = path.join(file, part);
    if (dir && Buffer.byteLength(part) !== part.length && !lstat(child)) {
      const equivalents = nodeFs.readdirSync(file).filter(value => value.normalize('NFC') === part);
      if (equivalents.length > 1) throw new Error('Several files share a normalized sync name');
      if (equivalents[0]) child = path.join(file, equivalents[0]);
    }
    file = child;
  }
  const stat = lstat(file);
  if (!stat) return [];
  if (!stat.isFile()) throw new Error('Sync path is not a regular file');
  return [{ file, stat }];
}
const windows = process.platform === 'win32';
const revision = (body: Uint8Array, executable: boolean) => revisionOf(`${revisionOf(body)}:${executable}`);
const isExecutable = (stat: Stats) => !windows && Boolean(stat.mode & 0o111);
const diskRevision = ({ file, stat }: Target) => revision(nodeFs.readFileSync(file), isExecutable(stat));
async function snapshot(file: string) {
  const handle = await fs.open(file, nodeFs.constants.O_RDONLY | (nodeFs.constants.O_NOFOLLOW ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('Sync path is not a regular file');
    const executable = isExecutable(stat);
    const bytes = stat.size > MAX_ITEM_BYTES ? Buffer.alloc(MAX_ITEM_BYTES + 1) : await handle.readFile();
    if (stat.size > MAX_ITEM_BYTES && (await handle.read(bytes, 0, bytes.length, 0)).bytesRead !== bytes.length) {
      throw new Error('Over-limit file changed during the sync read');
    }
    return { item: fileItem(bytes, executable ? { executable: true } : {}), revision: revision(bytes, executable) };
  } finally { await handle.close(); }
}

export const createFileTreeAdapter: typeof Support.createFileTreeAdapter = options => {
  const roots = [options.root, ...options.alternateRoots ?? []];
  const prefix = options.keyPrefix ?? [];
  const scope = options.scope ?? 'global';
  const lock = createLock();
  const targets = (name: string) => roots.flatMap(root => target(root, name));
  function resolve(key: string) {
    const parts = logicalKeyComponents(key);
    const name = logicalKey(...parts) === key ? relative(parts, prefix, safeFileComponent) : null;
    return name && options.include(name) ? name : null;
  }
  async function list(): Promise<Listing> {
    let complete = true;
    const items = new Map<string, Listing['items'][number]>();
    for (const root of roots) {
      const dir = await fs.lstat(root).catch(missing);
      if (!dir) continue;
      if (!dir.isDirectory()) throw new Error('Sync folder is not a directory');
      const files: string[] = [];
      async function walk(parent: string) {
        for (const entry of await fs.readdir(path.join(root, parent), { withFileTypes: true })) {
          if (!safeFileComponent(entry.name) || entry.name.includes('.tmp-')) continue;
          const name = path.posix.join(parent, entry.name);
          if (entry.isDirectory()) await walk(name);
          else if (!entry.isFile()) complete = false;
          else if (options.include(name)) files.push(name);
        }
      }
      await walk('');
      for (const name of files) {
        const key = logicalKey(...prefix, ...name.split('/'));
        if (items.has(key)) continue;
        const stat = await fs.lstat(path.join(root, name));
        if (!stat.isFile()) throw new Error('Sync file changed during listing');
        items.set(key, { key, scope, fingerprint: `${root}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}:${stat.mode}` });
      }
    }
    return { scopes: [{ id: scope, complete }], items: [...items.values()] };
  }
  function apply(op: ApplyOp): ApplyResult {
    const name = resolve(op.key);
    const action = decide(op, name, scope, targets, diskRevision, windows);
    if ('result' in action) return action;
    const { current, executable = false } = action;
    if (op.type === 'put' && name) {
      writeUserFile(current?.file ?? path.join(options.root, name), op.item.body, executable, current?.stat.mode);
      return { key: op.key, result: 'applied', revision: revision(op.item.body, executable) };
    }
    if (current) nodeFs.unlinkSync(current.file);
    return { key: op.key, result: 'applied', revision: null };
  }
  return {
    namespace: options.namespace, schemaVersion: 1, upload: options.upload ?? { mode: 'debounce', ms: 5000 },
    keepBase: 'body', compress: true, pad: false, available: () => ({ ok: true }), scopeOf: () => scope, list,
    async read(key) {
      const name = resolve(key);
      const source = name && targets(name)[0];
      if (!source) throw new Error(`${key} disappeared`);
      return snapshot(source.file);
    },
    apply: ops => lock(async () => ops.map(apply)),
    watch(markDirty) {
      const stops = roots.map(root => watchFolder(root, markDirty, async () => JSON.stringify(await list())));
      return () => { for (const stop of stops) stop(); };
    },
    async snapshot(dir) {
      for (const { key } of (await list()).items) {
        const name = resolve(key);
        const source = name && targets(name)[0];
        if (!source || !name) throw new Error('Sync file disappeared during backup');
        if (source.stat.size <= MAX_ITEM_BYTES) await writeFileDurable(path.join(dir, name), await fs.readFile(source.file));
      }
    },
    titleOf: key => resolve(key) ?? key,
  };
};
