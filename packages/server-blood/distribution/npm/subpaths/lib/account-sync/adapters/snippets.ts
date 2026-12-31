import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { binding } from '../../../native.js';
import { createGlobalSnippetFiles } from '../../snippets/snippets.js';
import { writeFileDurable } from '../state-store.js';
import { libraryDefaults } from './library-store.js';
import { fileItem, revisionOf, watchFolder } from './support.js';
import type { ApplyOp, ApplyResult } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createSnippetsAdapter as Factory } from '../../../../contracts/lib/account-sync/adapters/snippets.js';

const result = binding<{
  (op: ApplyOp, file: string | null): ApplyResult | undefined;
  (op: ApplyOp, file: string, outcome: string, changed: boolean, revision: string | null): ApplyResult;
}>('account.snippetResult');
function filename(key: string) {
  const [scope, file, ...tail] = logicalKeyComponents(key);
  if (scope !== 'global' || !file || tail.length || !/^[a-z0-9][a-z0-9_-]{0,79}\.md$/.test(file)) return null;
  return logicalKey(scope, file) === key ? file : null;
}
export const createSnippetsAdapter: typeof Factory = ({ openCodeConfigDir: root }) => {
  const store = createGlobalSnippetFiles(root);
  const list = () => Array.from(store.files(), ([name, info]) => ({
    key: logicalKey('global', name), scope: 'global', fingerprint: `${info.fingerprint}:${info.duplicate}`,
  }));
  return {
    ...libraryDefaults, namespace: 'snippets',
    list: async () => ({ scopes: [{ id: 'global', complete: true }], items: list() }),
    async read(key) {
      const file = filename(key);
      const current = file && store.files().get(file);
      if (!current) throw new Error('Snippet disappeared');
      const bytes = await fs.readFile(current.path);
      return { item: fileItem(bytes), revision: revisionOf(bytes) };
    },
    apply: async ops => ops.map((op): ApplyResult => {
      const file = filename(op.key);
      const invalid = result(op, file);
      if (invalid) return invalid;
      if (!file) throw new Error('Invalid snippet key');
      const bytes = op.type === 'put' ? Buffer.from(op.item.body) : null;
      let changed = false;
      const outcome = store.importFile(file, current => {
        changed = (current ? revisionOf(current) : null) !== op.expectedRevision;
        return changed ? undefined : bytes;
      });
      return result(op, file, outcome, changed, bytes && revisionOf(bytes));
    }),
    watch(notify) {
      const off = store.subscribeChanges(user => notify(user ? { origin: 'user' } : undefined));
      const stop = watchFolder(root, notify, async () => JSON.stringify(list()));
      return () => { off(); stop(); };
    },
    async snapshot(dir) {
      for (const [file, info] of store.files()) await writeFileDurable(path.join(dir, file), await fs.readFile(info.path));
    },
  };
};
