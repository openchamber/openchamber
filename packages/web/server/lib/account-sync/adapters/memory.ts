import { z } from 'zod';

import type { MemoryEntry, MemoryTarget } from '../../agent-memory/contracts.js';
import { MEMORY_BODY_MAX_LENGTH, MEMORY_TITLE_MAX_LENGTH } from '../../agent-memory/runtime.js';
import type { ApplyOp, Listing, SyncAdapter } from '../contracts.js';
import { applyEntries, entryId, entryResult, idleUpload, keyParts, knowledgeDefaults, listedScope, mergeJsonFields, portableProject, projectsFor, revision, snapshotItems, timestamp, watchTogether, withRevision } from './knowledge-support.js';
import type { AccountSyncServices } from './services.js';
import { jsonItem, parseJsonItem } from './support.js';

const entrySchema = z.strictObject({
  id: entryId, title: z.string().trim().min(1).max(MEMORY_TITLE_MAX_LENGTH),
  body: z.string().trim().min(1).max(MEMORY_BODY_MAX_LENGTH), type: z.enum(['fact', 'preference', 'reference']),
  createdAt: timestamp, updatedAt: timestamp, sessionId: entryId.optional(),
}).transform(({ sessionId, ...entry }) => sessionId ? { ...entry, sessionId } : entry);
const itemOf = ({ flagged: _flagged, ...entry }: MemoryEntry) => jsonItem(entry);
const scopeOf = (key: string) => keyParts(key).slice(0, -1).join('/');

export const createMemorySyncAdapter = ({ agentMemoryRuntime: store, projectIdentityRuntime: identity }: Pick<AccountSyncServices, 'agentMemoryRuntime' | 'projectIdentityRuntime'>): SyncAdapter => {
  const targetOf = (scope: string): MemoryTarget | null => {
    if (scope === 'global') return { scope: 'global' };
    if (!scope.startsWith('project/')) return null;
    const projectId = projectsFor(identity, scope.slice('project/'.length))[0];
    return projectId ? { scope: 'project', projectId } : null;
  };
  const apply = async (op: ApplyOp) => {
    const scope = scopeOf(op.key);
    const target = targetOf(scope);
    const id = keyParts(op.key).at(-1);
    if (!target || !id || (target.scope === 'project' && !portableProject(scope.slice('project/'.length)))) return entryResult(op, 'unavailable');
    let value = null;
    if (op.type === 'put') {
      try {
        value = parseJsonItem(op.item, entrySchema);
        if (revision(itemOf(value)) !== revision(op.item)) return entryResult(op, 'invalid');
      } catch {
        return entryResult(op, 'invalid');
      }
    }
    const result = await store.importEntry(target, id, value, (current) =>
      (current ? revision(itemOf(current)) : null) === op.expectedRevision,
    () => target.scope === 'global' || Boolean(target.projectId && identity.storageIdOf(target.projectId) === scope.slice('project/'.length)));
    return entryResult(op, result);
  };
  const adapter: SyncAdapter = {
    ...knowledgeDefaults, namespace: 'memory', upload: idleUpload, scopeOf, merge: mergeJsonFields,
    async list() {
      const listing: Listing = { scopes: [], items: [] };
      for (const scope of ['global', ...identity.identityIds().map((id) => `project/${id}`)]) {
        const target = targetOf(scope);
        await listedScope(listing, scope, async () => target ? (await store.readSyncEntries(target)).entries : null,
          (entry) => ({ id: entry.id, fingerprint: revision(itemOf(entry)) }));
      }
      return listing;
    },
    async read(key) {
      const target = targetOf(scopeOf(key));
      const id = keyParts(key).at(-1);
      const entry = target && (await store.readSyncEntries(target)).entries.find((entry) => entry.id === id);
      if (!entry) throw new Error('Memory entry is unavailable');
      return withRevision(itemOf(entry));
    },
    apply: (ops) => applyEntries(ops, apply),
    watch: (markDirty) => watchTogether(markDirty, store.subscribe, identity.subscribe),
    snapshot: (dir) => snapshotItems(adapter, dir),
  };
  return adapter;
};
