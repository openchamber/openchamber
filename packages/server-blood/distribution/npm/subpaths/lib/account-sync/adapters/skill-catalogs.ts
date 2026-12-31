import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { isPortableRepoSource } from './library-source.js';
import { globalListing, itemRevision, libraryDefaults, readLibraryItem, snapshotLibrary } from './library-store.js';
import { jsonItem, parseJsonItem, watchFolder } from './support.js';
import type { ApplyOp, ApplyResult, ItemBody } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createSkillCatalogsAdapter as Factory } from '../../../../contracts/lib/account-sync/adapters/skill-catalogs.js';

const text = z.string().min(1).refine(raw => raw.trim() === raw);
const incoming = z.strictObject({ id: text, label: text, source: text, subpath: z.string().min(1).optional() });
const catalog = incoming.extend({ gitIdentityId: text.optional() });
type Catalog = z.infer<typeof catalog>;
const portable = ({ source, subpath }: Catalog) => isPortableRepoSource(source)
  && (!subpath || subpath.split('/').every(part => part && part !== '.' && part !== '..' && !/[\\:\0]/.test(part)));
const item = ({ id, label, source, subpath }: Catalog) => jsonItem(subpath ? { id, label, source, subpath } : { id, label, source });
const revision = (value: Catalog) => itemRevision(item(value));
const update = binding<(op: ApplyOp, entries: Catalog[], value: Catalog | null, valid: boolean,
  key: typeof logicalKey, check: typeof portable, fingerprint: typeof revision) => ApplyResult>('account.catalogUpdate');

export const createSkillCatalogsAdapter: typeof Factory = ({ dataDir, settingsRuntime: runtime }) => {
  const load = async () => catalog.array().parse(await runtime.readAuthoritativeSkillCatalogs() ?? []);
  async function list() {
    const map = new Map<string, ItemBody>();
    for (const entry of await load()) {
      if (!portable(entry)) continue;
      const key = logicalKey(entry.id);
      if (map.has(key)) throw new Error('Duplicate skill catalog identity');
      map.set(key, item(entry));
    }
    return map;
  }
  return {
    ...libraryDefaults, namespace: 'skill-catalogs',
    list: async () => globalListing(await list()),
    read: async key => readLibraryItem(await list(), key),
    async apply(ops) {
      const results: ApplyResult[] = [];
      await runtime.updateSettingsFromDisk(async settings => {
        const entries = await load();
        results.length = 0;
        for (const op of ops) {
          const [id, ...tail] = logicalKeyComponents(op.key);
          const value = op.type === 'put' ? parseJsonItem(op.item, incoming) : null;
          const valid = Boolean(id && !tail.length && op.scope === 'global' && logicalKey(id) === op.key
            && (!value || (logicalKey(value.id) === op.key && portable(value))));
          results.push(update(op, entries, value, valid, logicalKey, portable, revision));
        }
        return results.some(result => result.result === 'applied') ? { ...settings, skillCatalogs: entries } : settings;
      });
      return results;
    },
    watch: notify => watchFolder(dataDir, notify, async () => JSON.stringify(globalListing(await list()).items)),
    snapshot: async dir => snapshotLibrary(dir, await list()),
  };
};
