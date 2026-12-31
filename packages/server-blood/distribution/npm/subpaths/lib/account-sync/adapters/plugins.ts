import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { isExistingPluginFileName } from '../../opencode/plugin-paths.js';
import { isPortablePluginRef, isPortablePluginSwitch } from '../../opencode/plugin-spec.js';
import { importSyncPluginEntry, readSyncPluginEntries } from '../../opencode/plugins.js';
import { globalListing, itemRevision, libraryDefaults, mergeLibraryFields, readLibraryItem, snapshotLibrary } from './library-store.js';
import { createFileTreeAdapter, jsonItem, parseJsonItem, watchFolder } from './support.js';
import type { ApplyOp, ApplyResult, ItemBody, MergeInput, MergeResult } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createPluginsAdapter as Create } from '../../../../contracts/lib/account-sync/adapters/plugins.js';

const refSchema = z.strictObject({ ref: z.string().refine(isPortablePluginRef) });
const disabled = z.array(z.string().refine(isPortablePluginSwitch)).refine(values =>
  values.every((value, i) => !i || value > (values[i - 1] ?? '')));
const switches = z.strictObject({ disabled });
const switchItem = (values: string[]) => jsonItem({ disabled: [...values].sort() });
const resultOf = binding<(op: ApplyOp, current: string | null, revision: string | null, localOptions?: boolean) => ApplyResult>('account.pluginResult');
const merge = binding<(input: MergeInput) => MergeResult>('account.pluginMerge');
export const createPluginsAdapter: typeof Create = ({ dataDir, openCodeConfigDir: dir, pluginSwitchStore: store, refreshPluginSwitches }) => {
  const tree = createFileTreeAdapter({
    namespace: 'plugins', root: path.join(dir, 'plugins'), alternateRoots: [path.join(dir, 'plugin')], include: isExistingPluginFileName,
  });
  function items() {
    const result = new Map<string, ItemBody>();
    const resources = store.readSyncResources();
    if (resources) result.set('switches', switchItem(resources));
    for (const { package: ref } of readSyncPluginEntries(dir)) {
      if (isPortablePluginRef(ref)) result.set(logicalKey('ref', ref), jsonItem({ ref }));
    }
    return result;
  }
  async function importSwitches(op: ApplyOp): Promise<ApplyResult> {
    const next = op.type === 'put' ? parseJsonItem(op.item, switches).disabled : null;
    const revision = next ? itemRevision(switchItem(next)) : null;
    let result = resultOf(op, op.expectedRevision, revision);
    store.importResources(current => {
      result = resultOf(op, current ? itemRevision(switchItem(current)) : null, revision);
      return result.result === 'applied' ? next : undefined;
    });
    if (result.result === 'applied') await refreshPluginSwitches();
    return result;
  }
  function importRef(op: ApplyOp): ApplyResult {
    const [, ref, ...extra] = logicalKeyComponents(op.key);
    if (!ref || extra.length || !isPortablePluginRef(ref) || logicalKey('ref', ref) !== op.key ||
      (op.type === 'put' && parseJsonItem(op.item, refSchema).ref !== ref)) {
      return { key: op.key, result: 'rejected', reason: 'Invalid or machine-bound plugin ref' };
    }
    const revision = itemRevision(jsonItem({ ref }));
    let result = resultOf(op, op.expectedRevision, revision);
    importSyncPluginEntry(dir, ref, current => {
      result = resultOf(op, current ? revision : null, revision, Boolean(current?.options));
      return result.result === 'applied' ? op.type : undefined;
    });
    return result;
  }
  return {
    ...libraryDefaults, namespace: 'plugins',
    async list() {
      const entries = globalListing(items());
      const files = await tree.list();
      return { scopes: [{ id: 'global', complete: files.scopes.every(scope => scope.complete) }], items: [...entries.items, ...files.items] };
    },
    read: async key => key === 'switches' || key.startsWith('ref/') ? readLibraryItem(items(), key) : tree.read(key),
    async apply(ops) {
      const results: ApplyResult[] = [];
      const files: ApplyOp[] = [];
      for (const op of ops) {
        if (op.scope !== 'global') results.push(resultOf(op, null, null));
        else if (op.key === 'switches') results.push(await importSwitches(op));
        else if (op.key.startsWith('ref/')) results.push(importRef(op));
        else files.push(op);
      }
      return results.concat(await tree.apply(files));
    },
    merge: input => input.key === 'switches' ? mergeLibraryFields(input, { sets: ['disabled'] }) : merge(input),
    watch(markDirty) {
      const files = tree.watch(markDirty);
      const config = watchFolder(dir, markDirty, async () => JSON.stringify(globalListing(items()).items));
      const changed = store.subscribeChanges(user => markDirty(user ? { origin: 'user' } : undefined));
      const disk = watchFolder(dataDir, markDirty, async () => {
        const info = await fs.stat(store.filePath).catch(() => null);
        return info ? `${info.ctimeMs}:${info.size}` : '';
      });
      return () => { files(); config(); disk(); changed(); };
    },
    async snapshot(dir) {
      await tree.snapshot?.(path.join(dir, 'files'));
      await snapshotLibrary(dir, items());
    },
  };
};
