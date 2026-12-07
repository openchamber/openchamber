import { diff3 } from '@openchamber/account-core';
import { z } from 'zod';

import { PLAN_FILE_PATTERN, PROJECT_PLAN_TITLE_MAX_LENGTH, type StoredPlan } from '../../project-context/contracts.js';
import { PLAN_FILE_MAX_BYTES } from '../../project-context/plan-file.js';
import type { ApplyOp, ItemBody, Listing, MergeInput, MergeResult, SyncAdapter } from '../contracts.js';
import { applyEntries, entryId, entryResult, idleUpload, keyParts, knowledgeDefaults, listedScope, mergeRecords, portableProject, projectsFor, revision, snapshotItems, timestamp, watchTogether, withRevision } from './knowledge-support.js';
import type { AccountSyncServices } from './services.js';
import { canonicalJsonText, fileItem, revisionOf, watchFolder } from './support.js';

const planSchema = z.strictObject({
  id: entryId, file: z.string().regex(PLAN_FILE_PATTERN), title: z.string().trim().min(1).max(PROJECT_PLAN_TITLE_MAX_LENGTH),
  createdAt: timestamp, pinned: z.boolean(), updatedAt: timestamp.optional(),
}).transform(({ updatedAt, ...plan }): StoredPlan => updatedAt === undefined ? plan : { ...plan, updatedAt });
const markdownOf = (item: ItemBody) => Buffer.from(item.body).toString('utf8');
const itemOf = ({ plan: { shared: _shared, ...plan }, raw }: { plan: StoredPlan; raw: string }) =>
  fileItem(Buffer.from(raw, 'utf8'), plan);
const scopeOf = (key: string) => keyParts(key)[0] ?? '';

export const planDiff = ({ base, local, remote }: { base: ItemBody | null; local: ItemBody | null; remote: ItemBody | null }) =>
  local && remote ? diff3(base ? markdownOf(base) : null, markdownOf(local), markdownOf(remote)) : null;

const merge = (input: MergeInput): MergeResult => {
  const body = planDiff({ base: input.base, local: input.local.item, remote: input.remote.item });
  if (!body) return { type: 'take-remote' };
  if (!body.clean) return { type: 'conflict', regions: body.regions };
  const meta = mergeRecords(input, (item) => item.meta);
  return meta ? { type: 'merged', item: fileItem(Buffer.from(body.text, 'utf8'), meta) } : { type: 'take-remote' };
};

export const createPlansSyncAdapter = ({ projectContextRuntime: store, projectIdentityRuntime: identity }: Pick<AccountSyncServices, 'projectContextRuntime' | 'projectIdentityRuntime'>): SyncAdapter => {
  const titles = new Map<string, string>();
  const apply = async (op: ApplyOp) => {
    const titled = op.type === 'put' ? planSchema.safeParse(op.item.meta) : null;
    if (titled?.success) titles.set(op.key, titled.data.title);
    const [scope, id, ...extra] = keyParts(op.key);
    if (!scope || !id || extra.length) return entryResult(op, 'invalid');
    if (!portableProject(scope)) return entryResult(op, 'unavailable');
    const project = projectsFor(identity, scope)[0];
    if (!project) return entryResult(op, 'unavailable');
    let value = null;
    if (op.type === 'put') {
      const plan = planSchema.safeParse(op.item.meta);
      const raw = markdownOf(op.item);
      if (!plan.success || op.item.body.length > PLAN_FILE_MAX_BYTES) return entryResult(op, 'invalid');
      value = { plan: plan.data, raw };
      if (revision(itemOf(value)) !== revision(op.item)) return entryResult(op, 'invalid');
    }
    return entryResult(op, await store.importPersonalPlan(project, id, value,
      (existing) => (existing ? revision(itemOf(existing)) : null) === op.expectedRevision,
      () => identity.storageIdOf(project) === scope));
  };
  const adapter: SyncAdapter = {
    ...knowledgeDefaults, namespace: 'plans', upload: idleUpload, scopeOf, merge,
    titleOf: (key) => titles.get(key) ?? keyParts(key).at(-1) ?? key,
    async writeResolution(key, text, expected) {
      const [scope, id, ...extra] = keyParts(key);
      const project = scope && id && !extra.length ? projectsFor(identity, scope)[0] : undefined;
      if (!project || !id) return false;
      try {
        return await store.updatePlan(project, id, { raw: text }, { expectedRaw: expected }) !== null;
      } catch {
        return false;
      }
    },
    async list() {
      const listing: Listing = { scopes: [], items: [] };
      for (const scope of identity.identityIds()) {
        const project = projectsFor(identity, scope)[0];
        await listedScope(listing, scope, () => project ? store.listPersonalPlans(project) : Promise.resolve(null),
          ({ plan, stamp }) => {
            titles.set(`${scope}/${plan.id}`, plan.title);
            return stamp ? { id: plan.id, fingerprint: revisionOf(`${stamp}:${canonicalJsonText({ ...plan })}`) } : null;
          });
      }
      return listing;
    },
    async read(key) {
      const [scope, id] = keyParts(key);
      const project = scope && projectsFor(identity, scope)[0];
      const entry = project && id && await store.readPersonalPlan(project, id);
      if (!entry) throw new Error('Personal plan is unavailable');
      return withRevision(itemOf(entry));
    },
    apply: (ops) => applyEntries(ops, apply),
    watch: (markDirty) => watchTogether(markDirty, store.subscribe, identity.subscribe,
      (dirty) => watchFolder(store.projectsDirPath, dirty, async () => JSON.stringify((await adapter.list()).items))),
    snapshot: (dir) => snapshotItems(adapter, dir),
  };
  return adapter;
};
