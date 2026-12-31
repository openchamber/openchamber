import { z } from 'zod';
import { binding } from '../../../native.js';
import * as knowledge from './knowledge-support.js';
import { jsonItem, parseJsonItem } from './support.js';
import type { MemoryEntry, MemoryTarget } from '../../../../contracts/lib/agent-memory/contracts.js';
import type { ApplyOp, Listing, SyncAdapter } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createMemorySyncAdapter as Factory } from '../../../../contracts/lib/account-sync/adapters/memory.js';

const schema = z.strictObject({
  id: knowledge.entryId, title: z.string().trim().min(1).max(60), body: z.string().trim().min(1).max(2000),
  type: z.enum(['fact', 'preference', 'reference']), createdAt: knowledge.timestamp, updatedAt: knowledge.timestamp,
  sessionId: knowledge.entryId.optional(),
}).transform(({ sessionId, ...entry }) => sessionId ? { ...entry, sessionId } : entry);
const item = ({ flagged: _flagged, ...rest }: MemoryEntry) => jsonItem(rest);
const resolve = binding<(scope: string, identity: Parameters<typeof knowledge.projectsFor>[0], projects: typeof knowledge.projectsFor) =>
  MemoryTarget | null>('account.memoryTarget');
const matches = binding<(current: MemoryEntry | null, encode: typeof item, revision: typeof knowledge.revision, op: ApplyOp) =>
  boolean>('account.personalMatches');
const scopeOf = (key: string) => knowledge.keyParts(key).slice(0, -1).join('/');

export const createMemorySyncAdapter: typeof Factory = ({ agentMemoryRuntime: store, projectIdentityRuntime: identity }) => {
  const targetOf = (scope: string) => resolve(scope, identity, knowledge.projectsFor);
  const adapter: SyncAdapter = {
    ...knowledge.knowledgeDefaults, namespace: 'memory', upload: knowledge.idleUpload, scopeOf, merge: knowledge.mergeJsonFields,
    async list() {
      const listing: Listing = { scopes: [], items: [] };
      for (const scope of ['global', ...identity.identityIds().map(id => `project/${id}`)]) {
        const target = targetOf(scope);
        await knowledge.listedScope(listing, scope, async () => target ? (await store.readSyncEntries(target)).entries : null,
          entry => ({ id: entry.id, fingerprint: knowledge.revision(item(entry)) }));
      }
      return listing;
    },
    async read(key) {
      const target = targetOf(scopeOf(key));
      const id = knowledge.keyParts(key).at(-1);
      const entry = target && (await store.readSyncEntries(target)).entries.find(value => value.id === id);
      if (!entry) throw new Error('Memory entry is unavailable');
      return knowledge.withRevision(item(entry));
    },
    apply: ops => knowledge.applyEntries(ops, async op => {
      const scope = scopeOf(op.key);
      const target = targetOf(scope);
      const project = scope.slice('project/'.length);
      const id = knowledge.keyParts(op.key).at(-1);
      if (!target || !id || (target.scope === 'project' && !knowledge.portableProject(project))) return knowledge.entryResult(op, 'unavailable');
      let value = null;
      if (op.type === 'put') {
        try {
          value = parseJsonItem(op.item, schema);
          if (knowledge.revision(item(value)) !== knowledge.revision(op.item)) return knowledge.entryResult(op, 'invalid');
        } catch { return knowledge.entryResult(op, 'invalid'); }
      }
      return knowledge.entryResult(op, await store.importEntry(target, id, value,
        current => matches(current, item, knowledge.revision, op),
        () => target.scope === 'global' || Boolean(target.projectId && identity.storageIdOf(target.projectId) === project)));
    }),
    watch: notify => knowledge.watchTogether(notify, store.subscribe, identity.subscribe),
    snapshot: dir => knowledge.snapshotItems(adapter, dir),
  };
  return adapter;
};
