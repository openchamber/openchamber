import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';

import type { ApplyResult, ItemBody, SyncAdapter } from '../contracts.js';
import { isPortableRepoSource } from './library-source.js';
import { globalListing, itemRevision, libraryDefaults, readLibraryItem, snapshotLibrary } from './library-store.js';
import type { AccountSyncServices } from './services.js';
import { jsonItem, parseJsonItem, watchFolder } from './support.js';

const text = z.string().min(1).refine((value) => value === value.trim());
const catalogSchema = z.strictObject({
  id: text,
  label: text,
  source: text,
  subpath: z.string().min(1).optional(),
  gitIdentityId: text.optional(),
});
const catalogsSchema = z.array(catalogSchema);
const portable = (entry: z.output<typeof catalogSchema>) => isPortableRepoSource(entry.source)
  && (!entry.subpath || entry.subpath.split('/').every((part) => part && part !== '.' && part !== '..' && !/[\\:\0]/.test(part)));

const projectCatalog = ({ id, label, source, subpath }: z.output<typeof catalogSchema>) =>
  jsonItem(subpath ? { id, label, source, subpath } : { id, label, source });

export const createSkillCatalogsAdapter = ({ dataDir, settingsRuntime }: Pick<AccountSyncServices, 'dataDir' | 'settingsRuntime'>): SyncAdapter => {
  const items = async () => {
    const catalogs = catalogsSchema.parse(await settingsRuntime.readAuthoritativeSkillCatalogs() ?? []);
    const items = new Map<string, ItemBody>();
    for (const entry of catalogs) {
      if (!portable(entry)) continue;
      const key = logicalKey(entry.id);
      if (items.has(key)) throw new Error('Duplicate skill catalog identity');
      items.set(key, projectCatalog(entry));
    }
    return items;
  };
  return {
    ...libraryDefaults,
    namespace: 'skill-catalogs',
    list: async () => globalListing(await items()),
    read: async (key) => readLibraryItem(await items(), key),
    async apply(ops) {
      const results: ApplyResult[] = [];
      await settingsRuntime.updateSettingsFromDisk(async (settings) => {
        const catalogs = catalogsSchema.parse(await settingsRuntime.readAuthoritativeSkillCatalogs() ?? []);
        let written = false;
        results.length = 0;
        for (const op of ops) {
          const [id, ...rest] = logicalKeyComponents(op.key);
          const incoming = op.type === 'put' ? parseJsonItem(op.item, catalogSchema.omit({ gitIdentityId: true })) : null;
          if (!id || rest.length || op.scope !== 'global' || logicalKey(id) !== op.key || (incoming && (logicalKey(incoming.id) !== op.key || !portable(incoming)))) {
            results.push({ key: op.key, result: 'rejected', reason: 'Invalid or machine-bound skill catalog' });
            continue;
          }
          const index = catalogs.findIndex((entry) => logicalKey(entry.id) === op.key);
          const current = catalogs[index];
          if (current && !portable(current)) {
            results.push({ key: op.key, result: 'deferred', reason: 'This machine has a local catalog with that ID' });
            continue;
          }
          if ((current ? itemRevision(projectCatalog(current)) : null) !== op.expectedRevision) {
            results.push({ key: op.key, result: 'changed' });
            continue;
          }
          if (incoming) {
            const next = { ...incoming };
            if (current?.gitIdentityId) Object.assign(next, { gitIdentityId: current.gitIdentityId });
            if (index >= 0) catalogs[index] = next;
            else catalogs.push(next);
          } else if (index >= 0) catalogs.splice(index, 1);
          written = true;
          results.push({ key: op.key, result: 'applied', revision: incoming ? itemRevision(projectCatalog(incoming)) : null });
        }
        return written ? { ...settings, skillCatalogs: catalogs } : settings;
      });
      return results;
    },
    watch: (markDirty) => watchFolder(dataDir, markDirty, async () => JSON.stringify(globalListing(await items()).items)),
    snapshot: async (dir) => snapshotLibrary(dir, await items()),
  };
};
