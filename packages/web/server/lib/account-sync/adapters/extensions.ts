import fs from 'node:fs/promises';
import path from 'node:path';
import { jsonEqual, mergeFields } from '@openchamber/account-core';
import { z } from 'zod';

import { createFolderChangeWatch } from '../../fs/folder-change-watch.js';
import { extensionsPersistPath, onExtensionStorePublished } from '../../guests/persist.js';
import { extensionSourceId } from '../../guests/sync-source.js';
import { extensionSyncItemSchema, importSyncedExtension, readPortableExtensions, validExtensionSyncItem } from '../../guests/sync-store.js';
import type { ApplyResult, ItemBody, SyncAdapter } from '../contracts.js';
import { writeFileDurable } from '../state-store.js';
import { JSON_CONTENT_TYPE, jsonItem, parseJsonItem, revisionOf } from './support.js';

const parse = (item: ItemBody) => parseJsonItem(item, extensionSyncItemSchema);
const jsonRecord = z.record(z.string(), z.json());
const scope = 'global';
const validKey = /^(?:git|zip)_[a-f0-9]{64}$/;

const parseCanonical = (item: ItemBody) => {
  if (item.contentType !== JSON_CONTENT_TYPE || Object.keys(item.meta).length !== 0) return null;
  try {
    const value = parse(item);
    return Buffer.from(item.body).equals(encode(value).item.body) ? value : null;
  } catch {
    return null;
  }
};

const encode = (value: ReturnType<typeof parse>) => {
  const item = jsonItem(jsonRecord.parse(value));
  return { item, revision: revisionOf(item.body) };
};

export const createExtensionsAdapter = ({ dataDir, openchamberVersion, gitBinary }: {
  dataDir: string;
  openchamberVersion?: string | undefined;
  gitBinary?: (() => string) | undefined;
}): SyncAdapter => {
  const persistPath = extensionsPersistPath(dataDir);
  const readAll = () => readPortableExtensions(persistPath, gitBinary?.());
  return {
    namespace: 'extensions',
    schemaVersion: 1,
    upload: { mode: 'debounce', ms: 5000 },
    keepBase: 'body',
    compress: true,
    pad: false,
    available: () => ({ ok: true }),
    scopeOf: () => scope,
    async list() {
      const items = (await readAll()).map((value) => ({
        key: extensionSourceId(value.source), scope, fingerprint: encode(value).revision,
      }));
      return { scopes: [{ id: scope, complete: true }], items };
    },
    async read(key) {
      const entry = (await readAll()).find((value) => extensionSourceId(value.source) === key);
      if (!entry) throw new Error('Extension source disappeared');
      return encode(entry);
    },
    async apply(ops) {
      const results: ApplyResult[] = [];
      for (const op of ops) {
        const value = op.type === 'put' ? parseCanonical(op.item) : null;
        if (!validKey.test(op.key) || (op.type === 'put' && (!value || !validExtensionSyncItem(op.key, value)))) {
          results.push({ key: op.key, result: 'rejected', reason: 'Invalid extension source or approval' });
          continue;
        }
        const revision = value ? encode(value).revision : null;
        const result = await importSyncedExtension({ persistPath, openchamberVersion, gitBinary: gitBinary?.() }, op.key, value,
          (current) => (current ? encode(current).revision : null) === op.expectedRevision);
        results.push(result.result === 'applied' ? { key: op.key, result: 'applied', revision } : { key: op.key, ...result });
      }
      return results;
    },
    merge({ base, local, remote }) {
      if (!local.item || !remote.item) return { type: 'take-remote' };
      const left = parseJsonItem(local.item, jsonRecord);
      const right = parseJsonItem(remote.item, jsonRecord);
      const { merged } = mergeFields({
        base: base ? parseJsonItem(base, jsonRecord) : null,
        local: { ...local, value: left },
        remote: { ...remote, value: right },
      });
      if (jsonEqual(merged, left)) return { type: 'take-local' };
      if (jsonEqual(merged, right)) return { type: 'take-remote' };
      return { type: 'merged', item: jsonItem(merged) };
    },
    watch(markDirty) {
      const unsubscribe = onExtensionStorePublished((file, origin) => {
        if (file === persistPath) markDirty(origin ? { origin } : undefined);
      });
      const watch = createFolderChangeWatch({
        root: dataDir,
        pollMs: 1000,
        fingerprint: async () => {
          const stat = await fs.stat(persistPath).catch((error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return null;
            throw error;
          });
          return stat ? `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}` : '';
        },
        onChange: () => markDirty(),
      });
      return () => { unsubscribe(); watch.stop(); };
    },
    async snapshot(dir) {
      for (const value of await readAll()) {
        await writeFileDurable(path.join(dir, `${extensionSourceId(value.source)}.json`), encode(value).item.body);
      }
    },
  };
};
