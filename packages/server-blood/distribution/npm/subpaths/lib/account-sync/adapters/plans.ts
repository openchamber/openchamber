import { diff3 } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { PLAN_FILE_PATTERN, PROJECT_PLAN_TITLE_MAX_LENGTH } from '../../project-context/contracts.js';
import { PLAN_FILE_MAX_BYTES } from '../../project-context/plan-file.js';
import * as knowledge from './knowledge-support.js';
import { canonicalJsonText, fileItem, revisionOf, watchFolder } from './support.js';
import type { StoredPlan } from '../../../../contracts/lib/project-context/contracts.js';
import type { ApplyOp, ItemBody, Listing, SyncAdapter } from '../../../../contracts/lib/account-sync/contracts.js';
import type * as Plans from '../../../../contracts/lib/account-sync/adapters/plans.js';

type Entry = { plan: StoredPlan; raw: string };
const schema = z.strictObject({
  id: knowledge.entryId, file: z.string().regex(PLAN_FILE_PATTERN),
  title: z.string().trim().min(1).max(PROJECT_PLAN_TITLE_MAX_LENGTH),
  createdAt: knowledge.timestamp, pinned: z.boolean(), updatedAt: knowledge.timestamp.optional(),
}).transform(({ updatedAt, ...plan }) => updatedAt === undefined ? plan : { ...plan, updatedAt });
const item = ({ plan: { shared: _shared, ...meta }, raw }: Entry) => fileItem(Buffer.from(raw), meta);
const markdown = (body: ItemBody) => Buffer.from(body.body).toString();
const resolve = binding<(parts: string[], portable: typeof knowledge.portableProject,
  identity: Parameters<typeof knowledge.projectsFor>[0], projects: typeof knowledge.projectsFor) =>
  'invalid' | 'unavailable' | { project: string; id: string; scope: string }>('account.planTarget');
const matches = binding<(current: Entry | null, encode: typeof item, revision: typeof knowledge.revision, op: ApplyOp) =>
  boolean>('account.personalMatches');
export const planDiff: typeof Plans.planDiff = ({ base, local, remote }) =>
  local && remote ? diff3(base ? markdown(base) : null, markdown(local), markdown(remote)) : null;

export const createPlansSyncAdapter: typeof Plans.createPlansSyncAdapter = ({ projectContextRuntime: store, projectIdentityRuntime: identity }) => {
  const titles = new Map<string, string>();
  const first = (scope: string) => knowledge.projectsFor(identity, scope)[0];
  const adapter: SyncAdapter = {
    ...knowledge.knowledgeDefaults, namespace: 'plans', upload: knowledge.idleUpload,
    scopeOf: key => knowledge.keyParts(key)[0] ?? '',
    titleOf: key => titles.get(key) ?? knowledge.keyParts(key).at(-1) ?? key,
    merge(input) {
      const body = planDiff({ base: input.base, local: input.local.item, remote: input.remote.item });
      if (!body) return { type: 'take-remote' };
      if (!body.clean) return { type: 'conflict', regions: body.regions };
      const fields = knowledge.mergeRecords(input, entry => entry.meta);
      return fields ? { type: 'merged', item: fileItem(Buffer.from(body.text), fields) } : { type: 'take-remote' };
    },
    async writeResolution(key, raw, expectedRaw) {
      const [scope, id, ...extra] = knowledge.keyParts(key);
      if (!scope || !id || extra.length) return false;
      const project = first(scope);
      if (!project) return false;
      try { return await store.updatePlan(project, id, { raw }, { expectedRaw }) !== null; }
      catch { return false; }
    },
    async list() {
      const listing: Listing = { scopes: [], items: [] };
      for (const scope of identity.identityIds()) {
        const project = first(scope);
        await knowledge.listedScope(listing, scope, async () => project ? store.listPersonalPlans(project) : null, ({ plan, stamp }) => {
          titles.set(`${scope}/${plan.id}`, plan.title);
          return stamp ? { id: plan.id, fingerprint: revisionOf(`${stamp}:${canonicalJsonText({ ...plan })}`) } : null;
        });
      }
      return listing;
    },
    async read(key) {
      const [scope, id] = knowledge.keyParts(key);
      const project = scope && first(scope);
      const plan = project && id && await store.readPersonalPlan(project, id);
      if (!plan) throw new Error('Personal plan is unavailable');
      return knowledge.withRevision(item(plan));
    },
    apply: ops => knowledge.applyEntries(ops, async op => {
      const plan = op.type === 'put' ? schema.safeParse(op.item.meta).data : undefined;
      if (plan) titles.set(op.key, plan.title);
      const target = resolve(knowledge.keyParts(op.key), knowledge.portableProject, identity, knowledge.projectsFor);
      if (typeof target === 'string') return knowledge.entryResult(op, target);
      const { project, id, scope } = target;
      let value = null;
      if (op.type === 'put') {
        if (!plan || op.item.body.length > PLAN_FILE_MAX_BYTES) return knowledge.entryResult(op, 'invalid');
        value = { plan, raw: markdown(op.item) };
        if (knowledge.revision(item(value)) !== knowledge.revision(op.item)) return knowledge.entryResult(op, 'invalid');
      }
      return knowledge.entryResult(op, await store.importPersonalPlan(project, id, value,
        current => matches(current, item, knowledge.revision, op), () => identity.storageIdOf(project) === scope));
    }),
    watch: notify => knowledge.watchTogether(notify, store.subscribe, identity.subscribe,
      dirty => watchFolder(store.projectsDirPath, dirty, async () => JSON.stringify((await adapter.list()).items))),
    snapshot: dir => knowledge.snapshotItems(adapter, dir),
  };
  return adapter;
};
