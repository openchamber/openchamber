import { binding } from '../../../native.js';
import { parseGlobalOverrideText } from '../../magic-prompts/runtime.js';
import { globalListing, itemRevision, libraryDefaults, mergeLibraryFields, readLibraryItem, snapshotLibrary } from './library-store.js';
import { jsonItem, watchFolder } from './support.js';
import type { ApplyOp, ApplyResult, ItemBody } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createMagicPromptsAdapter as Factory } from '../../../../contracts/lib/account-sync/adapters/magic-prompts.js';

const key = 'overrides';
const parse = (item: ItemBody) => parseGlobalOverrideText(Buffer.from(item.body).toString());
const outcome = binding<(op: ApplyOp, changed?: boolean, revision?: string | null) => ApplyResult | undefined>('account.knowledgeApplied');
const revision = (value: Record<string, string> | null) => value ? itemRevision(jsonItem(value)) : null;
export const createMagicPromptsAdapter: typeof Factory = ({ dataDir, magicPromptRuntime: runtime }) => {
  async function entries() {
    const values = await runtime.readSyncOverrides();
    return new Map(values ? [[key, jsonItem(values)]] : []);
  }
  return {
    ...libraryDefaults, namespace: 'magic-prompts',
    list: async () => globalListing(await entries()),
    read: async id => readLibraryItem(await entries(), id),
    async apply(ops) {
      const results: ApplyResult[] = [];
      for (const op of ops) {
        const rejected = outcome(op);
        if (rejected) { results.push(rejected); continue; }
        const value = op.type === 'put' ? parse(op.item) : null;
        let changed = false;
        await runtime.importOverrides(current => {
          changed = revision(current) !== op.expectedRevision;
          return changed ? current : value;
        });
        const result = outcome(op, changed, revision(value));
        if (result) results.push(result);
      }
      return results;
    },
    merge: input => mergeLibraryFields(input, { parse }),
    watch(markDirty) {
      const off = runtime.subscribeChanges(user => markDirty(user ? { origin: 'user' } : undefined));
      const stop = watchFolder(dataDir, markDirty, async () => revision(await runtime.readSyncOverrides()) ?? '');
      return () => { off(); stop(); };
    },
    snapshot: async dir => snapshotLibrary(dir, await entries()),
  };
};
