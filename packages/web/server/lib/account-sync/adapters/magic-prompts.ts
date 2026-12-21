import { parseGlobalOverrideText } from '../../magic-prompts/runtime.js';
import type { ApplyResult, ItemBody, SyncAdapter } from '../contracts.js';
import { globalListing, itemRevision, libraryDefaults, mergeLibraryFields, readLibraryItem, snapshotLibrary } from './library-store.js';
import type { AccountSyncServices } from './services.js';
import { jsonItem, watchFolder } from './support.js';

const KEY = 'overrides';
const parse = (item: ItemBody) => parseGlobalOverrideText(Buffer.from(item.body).toString('utf8'));
const bodyOf = (overrides: Record<string, string> | null) => overrides ? jsonItem(overrides) : null;

export const createMagicPromptsAdapter = ({ dataDir, magicPromptRuntime }: Pick<AccountSyncServices, 'dataDir' | 'magicPromptRuntime'>): SyncAdapter => {
  const items = async () => {
    const item = bodyOf(await magicPromptRuntime.readSyncOverrides());
    return new Map(item ? [[KEY, item]] : []);
  };
  return {
    ...libraryDefaults,
    namespace: 'magic-prompts',
    list: async () => globalListing(await items()),
    read: async (key) => readLibraryItem(await items(), key),
    async apply(ops) {
      const results: ApplyResult[] = [];
      for (const op of ops) {
        if (op.key !== KEY || op.scope !== 'global') {
          results.push({ key: op.key, result: 'rejected', reason: 'Invalid magic prompts key' });
          continue;
        }
        const parsed = op.type === 'put' ? parse(op.item) : null;
        let changed = false;
        await magicPromptRuntime.importOverrides((current) => {
          const item = bodyOf(current);
          changed = (item ? itemRevision(item) : null) !== op.expectedRevision;
          return changed ? current : parsed;
        });
        const item = bodyOf(parsed);
        results.push(changed ? { key: op.key, result: 'changed' } : { key: op.key, result: 'applied', revision: item ? itemRevision(item) : null });
      }
      return results;
    },
    merge: (input) => mergeLibraryFields(input, { parse }),
    watch(markDirty) {
      const stopChanges = magicPromptRuntime.subscribeChanges((user) => markDirty(user ? { origin: 'user' } : undefined));
      const stopFile = watchFolder(dataDir, markDirty, async () => {
        const item = (await items()).get(KEY);
        return item ? itemRevision(item) : '';
      });
      return () => { stopChanges(); stopFile(); };
    },
    snapshot: async (dir) => snapshotLibrary(dir, await items()),
  };
};
