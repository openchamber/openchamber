import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { diff3, logicalKey, logicalKeyComponents } from '@openchamber/account-core';

import type { ApplyOp, ApplyResult, ItemBody, Listing, MergeInput, MergeResult, SyncAdapter } from '../contracts.js';
import { writeFileDurable } from '../state-store.js';

export type FolderAdapterHooks = {
  failList?: boolean;
  beforeApply?: (ops: ApplyOp[]) => Promise<void>;
  mergeText?: boolean;
  schemaVersion?: number;
  absentScopes?: Set<string>;
  unreadableScopes?: Set<string>;
};

const revisionOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('base64url');

const walk = async (root: string, relative = ''): Promise<string[]> => {
  const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await walk(root, child));
    else if (entry.isFile()) files.push(child);
  }
  return files;
};

export const createFolderAdapter = (root: string, hooks: FolderAdapterHooks = {}, namespace = 'sync-test'): SyncAdapter & { hooks: FolderAdapterHooks } => {
  const fileOf = (key: string) => path.join(root, ...logicalKeyComponents(key));
  const scopeOf = (key: string) => logicalKeyComponents(key)[0] ?? '';
  const readFile = async (key: string): Promise<Uint8Array | null> => {
    try {
      return new Uint8Array(await fs.readFile(fileOf(key)));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
      throw error;
    }
  };
  let lock: Promise<void> = Promise.resolve();
  const locked = <T>(task: () => Promise<T>): Promise<T> => {
    const run = lock.then(task, task);
    lock = run.then(() => undefined, () => undefined);
    return run;
  };

  const adapter: SyncAdapter & { hooks: FolderAdapterHooks } = {
    hooks,
    namespace,
    get schemaVersion() {
      return hooks.schemaVersion ?? 1;
    },
    upload: { mode: 'debounce', ms: 100 },
    keepBase: 'body',
    compress: true,
    pad: false,
    available: () => ({ ok: true }),
    scopeOf,
    async list(): Promise<Listing> {
      if (hooks.failList) throw new Error('The store could not be read');
      const scopes = (await fs.readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory())
        .map((entry) => ({ id: entry.name, complete: !hooks.unreadableScopes?.has(entry.name) }));
      const items = [];
      for (const file of await walk(root)) {
        const stat = await fs.stat(path.join(root, file));
        const parts = file.split('/');
        if (parts.length < 2 || hooks.unreadableScopes?.has(parts[0] ?? '')) continue;
        items.push({ key: logicalKey(...parts), scope: parts[0] ?? '', fingerprint: `${stat.mtimeMs}:${stat.size}` });
      }
      return { scopes, items };
    },
    async read(key: string) {
      const bytes = await readFile(key);
      if (!bytes) throw new Error(`${key} disappeared`);
      return { item: { body: bytes, contentType: 'application/octet-stream', meta: {} }, revision: revisionOf(bytes) };
    },
    async apply(ops: ApplyOp[]): Promise<ApplyResult[]> {
      await hooks.beforeApply?.(ops);
      return locked(async () => {
        const results: ApplyResult[] = [];
        for (const op of ops) {
          if (hooks.absentScopes?.has(op.scope)) {
            results.push({ key: op.key, result: 'deferred', reason: 'scope is not on this machine' });
            continue;
          }
          const current = await readFile(op.key);
          const currentRevision = current ? revisionOf(current) : null;
          if (currentRevision !== op.expectedRevision) {
            results.push({ key: op.key, result: 'changed' });
            continue;
          }
          if (op.type === 'put') {
            await writeFileDurable(fileOf(op.key), op.item.body);
            results.push({ key: op.key, result: 'applied', revision: revisionOf(op.item.body) });
          } else {
            await fs.rm(fileOf(op.key), { force: true });
            results.push({ key: op.key, result: 'applied', revision: null });
          }
        }
        return results;
      });
    },
    watch: () => () => undefined,
    async snapshot(dir: string) {
      await fs.cp(root, dir, { recursive: true });
    },
  };
  if (hooks.mergeText) {
    adapter.merge = (input: MergeInput): MergeResult => {
      const text = (item: ItemBody | null) => (item ? Buffer.from(item.body).toString('utf8') : null);
      const local = text(input.local.item);
      const remote = text(input.remote.item);
      if (local === null || remote === null) return { type: 'take-remote' };
      const result = diff3(text(input.base), local, remote);
      if (!result.clean) return { type: 'conflict', regions: result.regions };
      return { type: 'merged', item: { body: new Uint8Array(Buffer.from(result.text, 'utf8')), contentType: 'application/octet-stream', meta: {} } };
    };
  }
  return adapter;
};
