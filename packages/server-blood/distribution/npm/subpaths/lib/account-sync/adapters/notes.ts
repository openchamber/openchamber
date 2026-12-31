import { z } from 'zod';
import { binding } from '../../../native.js';
import { PROJECT_NOTE_BODY_MAX_LENGTH, PROJECT_TODO_TEXT_MAX_LENGTH } from '../../project-context/contracts.js';
import * as knowledge from './knowledge-support.js';
import { jsonItem, parseJsonItem } from './support.js';
import type { ProjectNote, ProjectTodo } from '../../../../contracts/lib/project-context/contracts.js';
import type { ApplyOp, Listing, SyncAdapter } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createNotesTodosSyncAdapters as Factory } from '../../../../contracts/lib/account-sync/adapters/notes.js';

const { timestamp, entryId } = knowledge;
const common = { id: entryId, createdAt: timestamp, planId: entryId.optional() };
const note = z.strictObject({
  ...common, body: z.string().trim().min(1).max(PROJECT_NOTE_BODY_MAX_LENGTH), updatedAt: timestamp,
  source: z.enum(['manual', 'selection', 'agent']), pinned: z.boolean(),
  origin: z.strictObject({ sessionId: entryId, messageId: entryId.optional() }).optional(),
}).transform(({ planId, origin, ...fields }): ProjectNote => ({
  ...fields, ...(planId && { planId }), ...(origin && { origin: {
    sessionId: origin.sessionId, ...(origin.messageId && { messageId: origin.messageId }),
  } }),
}));
const todo = z.strictObject({
  ...common, text: z.string().trim().min(1).max(PROJECT_TODO_TEXT_MAX_LENGTH), completed: z.boolean(),
  dependsOn: entryId.array().min(1).refine(ids => new Set(ids).size === ids.length).optional(),
}).transform(({ planId, dependsOn, ...fields }): ProjectTodo => ({
  ...fields, ...(planId && { planId }), ...(dependsOn && { dependsOn }),
}));
type Entry = ProjectNote | ProjectTodo;
function item(value: Entry) {
  if (!('body' in value)) return jsonItem({ ...value });
  const { origin, ...fields } = value;
  return jsonItem(origin ? { ...fields, origin: { ...origin } } : fields);
}
const matches = binding<(current: Entry | null, encode: typeof item, revision: typeof knowledge.revision, op: ApplyOp) =>
  boolean>('account.personalMatches');

export const createNotesTodosSyncAdapters: typeof Factory = ({ projectContextRuntime: store, projectIdentityRuntime: identity }) =>
  (['notes', 'todos'] as const).map(namespace => {
    const schema = namespace === 'notes' ? note : todo;
    const projects = (scope: string) => knowledge.projectsFor(identity, scope);
    async function load(scope: string) {
      for (const project of projects(scope)) {
        const values = await store.readPersonalEntries(project, namespace);
        if (values) return values;
      }
      return null;
    }
    const adapter: SyncAdapter = {
      ...knowledge.knowledgeDefaults, namespace, upload: knowledge.idleUpload, merge: knowledge.mergeJsonFields,
      scopeOf: key => knowledge.keyParts(key)[0] ?? '',
      async list() {
        const listing: Listing = { scopes: [], items: [] };
        for (const scope of identity.identityIds()) {
          await knowledge.listedScope<Entry>(listing, scope, () => load(scope),
            value => ({ id: value.id, fingerprint: knowledge.revision(item(value)) }));
        }
        return listing;
      },
      async read(key) {
        const [scope, id] = knowledge.keyParts(key);
        const entry = scope && (await load(scope))?.find(value => value.id === id);
        if (!entry) throw new Error('Personal project entry is unavailable');
        return knowledge.withRevision(item(entry));
      },
      apply: ops => knowledge.applyEntries(ops, async op => {
        const [scope, id, ...extra] = knowledge.keyParts(op.key);
        if (!scope || !id || extra.length) return knowledge.entryResult(op, 'invalid');
        if (!knowledge.portableProject(scope)) return knowledge.entryResult(op, 'unavailable');
        let value = null;
        if (op.type === 'put') {
          try {
            value = parseJsonItem(op.item, schema);
            if (knowledge.revision(item(value)) !== knowledge.revision(op.item)) return knowledge.entryResult(op, 'invalid');
          } catch { return knowledge.entryResult(op, 'invalid'); }
        }
        for (const project of projects(scope)) {
          const result = await store.importPersonalEntry(project, namespace, id, value,
            existing => matches(existing, item, knowledge.revision, op), () => identity.storageIdOf(project) === scope);
          if (result !== 'unavailable') return knowledge.entryResult(op, result);
        }
        return knowledge.entryResult(op, 'unavailable');
      }),
      watch: notify => knowledge.watchTogether(notify, store.subscribe, identity.subscribe),
      snapshot: dir => knowledge.snapshotItems(adapter, dir),
    };
    return adapter;
  });
