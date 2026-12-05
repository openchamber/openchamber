import fs from 'node:fs/promises';
import path from 'node:path';

import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';

import { createGlobalSnippetFiles } from '../../snippets/snippets.js';
import type { SyncAdapter } from '../contracts.js';
import { writeFileDurable } from '../state-store.js';
import { libraryDefaults } from './library-store.js';
import type { AccountSyncServices } from './services.js';
import { fileItem, revisionOf, watchFolder } from './support.js';

export const createSnippetsAdapter = ({ openCodeConfigDir }: Pick<AccountSyncServices, 'openCodeConfigDir'>): SyncAdapter => {
  const store = createGlobalSnippetFiles(openCodeConfigDir);
  const fileOf = (key: string) => {
    const [scope, file, ...rest] = logicalKeyComponents(key);
    return scope === 'global' && file && rest.length === 0 && /^[a-z0-9][a-z0-9_-]{0,79}\.md$/.test(file) && logicalKey(scope, file) === key ? file : null;
  };
  const listing = () => Array.from(store.files(), ([file, { fingerprint, duplicate }]) => ({
    key: logicalKey('global', file), scope: 'global', fingerprint: `${fingerprint}:${duplicate}`,
  }));
  return {
    ...libraryDefaults,
    namespace: 'snippets',
    async list() {
      return { scopes: [{ id: 'global', complete: true }], items: listing() };
    },
    async read(key) {
      const file = fileOf(key);
      const current = file && store.files().get(file);
      if (!current) throw new Error('Snippet disappeared');
      const bytes = await fs.readFile(current.path);
      return { item: fileItem(bytes), revision: revisionOf(bytes) };
    },
    async apply(ops) {
      return ops.map((op) => {
        const file = fileOf(op.key);
        if (!file || op.scope !== 'global') return { key: op.key, result: 'rejected', reason: 'Invalid snippet key' };
        let changed = false;
        const next = op.type === 'put' ? Buffer.from(op.item.body) : null;
        const result = store.importFile(file, (current) => {
          changed = (current ? revisionOf(current) : null) !== op.expectedRevision;
          return changed ? undefined : next;
        });
        if (result === 'duplicate') return { key: op.key, result: 'deferred', reason: 'A second local snippet uses this filename' };
        return changed ? { key: op.key, result: 'changed' } : { key: op.key, result: 'applied', revision: next ? revisionOf(next) : null };
      });
    },
    watch(markDirty) {
      const stopChanges = store.subscribeChanges((user) => markDirty(user ? { origin: 'user' } : undefined));
      const stopFiles = watchFolder(openCodeConfigDir, markDirty, async () => JSON.stringify(listing()));
      return () => { stopChanges(); stopFiles(); };
    },
    async snapshot(dir) {
      for (const [file, current] of store.files()) await writeFileDurable(path.join(dir, file), await fs.readFile(current.path));
    },
  };
};
