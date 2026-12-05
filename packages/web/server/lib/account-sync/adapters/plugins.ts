import fs from 'node:fs/promises';
import path from 'node:path';

import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';

import { isExistingPluginFileName } from '../../opencode/plugin-paths.js';
import { isPortablePluginRef, isPortablePluginSwitch } from '../../opencode/plugin-spec.js';
import { importSyncPluginEntry, readSyncPluginEntries } from '../../opencode/plugins.js';
import type { ApplyResult, ItemBody, SyncAdapter } from '../contracts.js';
import { globalListing, itemRevision, libraryDefaults, mergeLibraryFields, readLibraryItem, snapshotLibrary } from './library-store.js';
import type { AccountSyncServices } from './services.js';
import { createFileTreeAdapter, jsonItem, parseJsonItem, watchFolder } from './support.js';

const KEY = 'switches';
const refSchema = z.strictObject({ ref: z.string().refine(isPortablePluginRef) });
const disabledSchema = z.array(z.string().refine(isPortablePluginSwitch)).refine((entries) => entries.every((entry, index) => !index || entry > (entries[index - 1] ?? '')));
const switchesSchema = z.strictObject({ disabled: disabledSchema });
const switchItem = (resources: string[]) => jsonItem({ disabled: [...resources].sort() });

export const createPluginsAdapter = ({ dataDir, openCodeConfigDir, pluginSwitchStore, refreshPluginSwitches }: Pick<AccountSyncServices, 'dataDir' | 'openCodeConfigDir' | 'pluginSwitchStore' | 'refreshPluginSwitches'>): SyncAdapter => {
  const files = createFileTreeAdapter({
    namespace: 'plugins',
    root: path.join(openCodeConfigDir, 'plugins'),
    alternateRoots: [path.join(openCodeConfigDir, 'plugin')],
    include: isExistingPluginFileName,
  });
  const items = () => {
    const resources = pluginSwitchStore.readSyncResources();
    const items = new Map<string, ItemBody>();
    if (resources) items.set(KEY, switchItem(resources));
    for (const entry of readSyncPluginEntries(openCodeConfigDir)) {
      if (isPortablePluginRef(entry.package)) items.set(logicalKey('ref', entry.package), jsonItem({ ref: entry.package }));
    }
    return items;
  };
  return {
    ...libraryDefaults,
    namespace: 'plugins',
    async list() {
      const entries = globalListing(items());
      const tree = await files.list();
      return { scopes: [{ id: 'global', complete: tree.scopes.every((scope) => scope.complete) }], items: [...entries.items, ...tree.items] };
    },
    read: async (key) => key === KEY || key.startsWith('ref/') ? readLibraryItem(items(), key) : files.read(key),
    async apply(ops) {
      const results: ApplyResult[] = [];
      const fileOps = [];
      for (const op of ops) {
        if (op.scope !== 'global') {
          results.push({ key: op.key, result: 'rejected', reason: 'Invalid plugin scope' });
          continue;
        }
        if (op.key === KEY) {
          const next = op.type === 'put' ? parseJsonItem(op.item, switchesSchema).disabled : null;
          let changed = false;
          pluginSwitchStore.importResources((current) => {
            changed = (current ? itemRevision(switchItem(current)) : null) !== op.expectedRevision;
            if (changed) return undefined;
            return next;
          });
          if (!changed) await refreshPluginSwitches();
          results.push(changed ? { key: op.key, result: 'changed' } : { key: op.key, result: 'applied', revision: next ? itemRevision(switchItem(next)) : null });
        } else if (op.key.startsWith('ref/')) {
          const [, ref, ...rest] = logicalKeyComponents(op.key);
          if (!ref || rest.length || !isPortablePluginRef(ref) || logicalKey('ref', ref) !== op.key
            || (op.type === 'put' && parseJsonItem(op.item, refSchema).ref !== ref)) {
            results.push({ key: op.key, result: 'rejected', reason: 'Invalid or machine-bound plugin ref' });
            continue;
          }
          const revision = itemRevision(jsonItem({ ref }));
          let result: ApplyResult = { key: op.key, result: 'applied', revision: op.type === 'put' ? revision : null };
          importSyncPluginEntry(openCodeConfigDir, ref, (current) => {
            if ((current ? revision : null) !== op.expectedRevision) result = { key: op.key, result: 'changed' };
            else if (current?.options && op.type === 'delete') result = { key: op.key, result: 'deferred', reason: 'This plugin has machine-local options' };
            else return op.type;
            return undefined;
          });
          results.push(result);
        } else {
          fileOps.push(op);
        }
      }
      return [...results, ...await files.apply(fileOps)];
    },
    merge(input) {
      if (input.key === KEY) return mergeLibraryFields(input, { sets: ['disabled'] });
      if (!input.local.item) return { type: 'take-remote' };
      if (!input.remote.item) return { type: 'take-local' };
      return input.local.t > input.remote.t || (input.local.t === input.remote.t && input.local.device >= input.remote.device)
        ? { type: 'take-local' } : { type: 'take-remote' };
    },
    watch(markDirty) {
      const fingerprint = async () => JSON.stringify(globalListing(items()).items);
      const stopFiles = files.watch(markDirty);
      const stopConfig = watchFolder(openCodeConfigDir, markDirty, fingerprint);
      const stopChanges = pluginSwitchStore.subscribeChanges((user) => markDirty(user ? { origin: 'user' } : undefined));
      const stopSwitches = watchFolder(dataDir, markDirty, async () => {
        const stat = await fs.stat(pluginSwitchStore.filePath).catch(() => null);
        return stat ? `${stat.ctimeMs}:${stat.size}` : '';
      });
      return () => { stopFiles(); stopConfig(); stopSwitches(); stopChanges(); };
    },
    async snapshot(dir) {
      await files.snapshot?.(path.join(dir, 'files'));
      await snapshotLibrary(dir, items());
    },
  };
};
