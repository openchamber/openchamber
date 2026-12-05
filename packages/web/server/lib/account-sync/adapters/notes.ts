import { z } from 'zod';

import { PROJECT_NOTE_BODY_MAX_LENGTH, PROJECT_TODO_TEXT_MAX_LENGTH } from '../../project-context/contracts.js';
import type { ProjectNote, ProjectTodo } from '../../project-context/contracts.js';
import type { ApplyOp, Listing, SyncAdapter } from '../contracts.js';
import { applyEntries, entryId, entryResult, idleUpload, keyParts, knowledgeDefaults, listedScope, mergeJsonFields, portableProject, projectsFor, revision, snapshotItems, timestamp, watchTogether, withRevision } from './knowledge-support.js';
import type { AccountSyncServices } from './services.js';
import { jsonItem, parseJsonItem } from './support.js';

const common = { id: entryId, createdAt: timestamp, planId: entryId.optional() };
const noteSchema = z.strictObject({
  ...common, body: z.string().trim().min(1).max(PROJECT_NOTE_BODY_MAX_LENGTH), updatedAt: timestamp,
  source: z.enum(['manual', 'selection', 'agent']), pinned: z.boolean(),
  origin: z.strictObject({ sessionId: entryId, messageId: entryId.optional() }).optional(),
}).transform(({ planId, origin, ...entry }): ProjectNote => {
  const note: ProjectNote = { ...entry };
  if (planId) note.planId = planId;
  if (origin) {
    note.origin = { sessionId: origin.sessionId };
    if (origin.messageId) note.origin.messageId = origin.messageId;
  }
  return note;
});
const todoSchema = z.strictObject({
  ...common, text: z.string().trim().min(1).max(PROJECT_TODO_TEXT_MAX_LENGTH), completed: z.boolean(),
  dependsOn: z.array(entryId).min(1).refine((ids) => new Set(ids).size === ids.length).optional(),
}).transform(({ planId, dependsOn, ...entry }): ProjectTodo => {
  const todo: ProjectTodo = { ...entry };
  if (planId) todo.planId = planId;
  if (dependsOn) todo.dependsOn = dependsOn;
  return todo;
});
const scopeOf = (key: string) => keyParts(key)[0] ?? '';
const itemOf = (entry: ProjectNote | ProjectTodo) => {
  if ('body' in entry) {
    const { origin, ...fields } = entry;
    return jsonItem(origin ? { ...fields, origin: { ...origin } } : fields);
  }
  return jsonItem({ ...entry });
};

export const createNotesTodosSyncAdapters = ({ projectContextRuntime: store, projectIdentityRuntime: identity }: Pick<AccountSyncServices, 'projectContextRuntime' | 'projectIdentityRuntime'>): SyncAdapter[] =>
  (['notes', 'todos'] as const).map((namespace) => {
    const schema = namespace === 'notes' ? noteSchema : todoSchema;
    const load = async (scope: string) => {
      for (const project of projectsFor(identity, scope)) {
        const entries = await store.readPersonalEntries(project, namespace);
        if (entries) return entries;
      }
      return null;
    };
    const apply = async (op: ApplyOp) => {
      const [scope, id, ...extra] = keyParts(op.key);
      if (!scope || !id || extra.length) return entryResult(op, 'invalid');
      if (!portableProject(scope)) return entryResult(op, 'unavailable');
      let value = null;
      if (op.type === 'put') {
        try {
          value = parseJsonItem(op.item, schema);
          if (revision(itemOf(value)) !== revision(op.item)) return entryResult(op, 'invalid');
        } catch {
          return entryResult(op, 'invalid');
        }
      }
      for (const project of projectsFor(identity, scope)) {
        const result = await store.importPersonalEntry(project, namespace, id, value,
          (existing) => (existing ? revision(itemOf(existing)) : null) === op.expectedRevision,
          () => identity.storageIdOf(project) === scope);
        if (result !== 'unavailable') return entryResult(op, result);
      }
      return entryResult(op, 'unavailable');
    };
    const adapter: SyncAdapter = {
      ...knowledgeDefaults, namespace, upload: idleUpload, scopeOf, merge: mergeJsonFields,
      async list() {
        const listing: Listing = { scopes: [], items: [] };
        for (const scope of identity.identityIds()) {
          await listedScope<ProjectNote | ProjectTodo>(listing, scope, () => load(scope), (entry) => ({ id: entry.id, fingerprint: revision(itemOf(entry)) }));
        }
        return listing;
      },
      async read(key) {
        const [scope, id] = keyParts(key);
        const entry = scope && (await load(scope))?.find((entry) => entry.id === id);
        if (!entry) throw new Error('Personal project entry is unavailable');
        return withRevision(itemOf(entry));
      },
      apply: (ops) => applyEntries(ops, apply),
      watch: (markDirty) => watchTogether(markDirty, store.subscribe, identity.subscribe),
      snapshot: (dir) => snapshotItems(adapter, dir),
    };
    return adapter;
  });
