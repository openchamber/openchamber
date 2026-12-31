import { logicalKey, type JsonObject } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { createPersonalLoopFiles } from '../../scheduled-tasks/personal-loop-files.js';
import * as knowledge from './knowledge-support.js';
import { mergeLoop } from './loop-merge.js';
import { fileItem, jsonItem, MAX_ITEM_BYTES, parseJsonItem, watchFolder } from './support.js';
import type { createTasksSyncAdapter as Factory } from '../../../../contracts/lib/account-sync/adapters/tasks.js';
import type { ApplyOp, ItemBody, Listing } from '../../../../contracts/lib/account-sync/contracts.js';
import type { ScheduledTask } from '../../../../contracts/lib/projects/contracts.js';
import type { DeletedTask } from '../../../../contracts/lib/projects/deleted-task-records.js';

const { entryId, revision, entryResult, keyParts, portableProject } = knowledge;
const record = z.record(z.string(), z.json());
const definition = z.strictObject({
  id: entryId, name: entryId, enabled: z.boolean(), runsOn: entryId.nullable(),
  schedule: record, execution: record, runInWorktree: z.literal(true).optional(), baseBranch: entryId.optional(),
});
const activation = z.object({ enabled: z.boolean().default(false), runsOn: entryId.nullable().default(null) });
type Activation = z.infer<typeof activation>;
type Located = { project: string; task: ScheduledTask };
type Scan = { projects: string[]; loops: { project: string; id: string }[] };
const encode = binding<(task: ScheduledTask, device: string) => JsonObject>('account.taskDefinition');
const owner = binding<(base: Activation | null, local: Activation | null, remote: Activation | null, devices: Set<string>) =>
  Activation | undefined>('account.taskOwner');
const portable = binding<(task: ScheduledTask) => boolean>('account.taskPortable');
const target = binding<(matches: Located[], fallback?: string) => string | null | undefined>('account.taskTarget');
const adopt = binding<(loops: Scan['loops'], checked: Set<string>, counts: Map<string, number>, scope: string) =>
  DeletedTask[]>('account.taskAdopt');
const scopeOf = (key: string) => keyParts(key)[0] ?? '';
const state = (item: ItemBody | null) => item && activation.parse(parseJsonItem(item, record));
function keyOf({ scope, id }: DeletedTask) {
  try { return portableProject(scope) && id.normalize('NFC') === id ? logicalKey(scope, id) : null; }
  catch { return null; }
}
export const createTasksSyncAdapter: typeof Factory = ({
  homeDir, deviceId, projectConfigRuntime: store, projectIdentityRuntime: identity, scheduledTasksRuntime: scheduler,
}, previous = []) => {
  const loops = createPersonalLoopFiles(homeDir, MAX_ITEM_BYTES);
  store.configureTaskSyncDevice(deviceId, previous);
  const devices = new Set([...previous, deviceId]);
  void scheduler.syncAllProjects().catch(error =>
    console.warn('[account-sync] tasks were not refreshed for this device:', error instanceof Error ? error.message : error));
  const itemOf = (task: ScheduledTask) => jsonItem(encode(task, deviceId));
  const projects = (scope: string) => knowledge.projectsFor(identity, scope);
  const deleted = store.deletedTasks;
  async function load(scope: string, scan?: Scan) {
    const values: Located[] = [];
    for (const project of projects(scope)) {
      for (const task of await store.listSyncTasks(project)) {
        if (!task.loopFile) values.push({ project, task });
        else if (store.ownsScheduledTask(task)) scan?.loops.push({ project, id: task.id });
      }
      scan?.projects.push(project);
    }
    return values;
  }
  const find = async (scope: string, id: string) => (await load(scope)).filter(entry => entry.task.id === id);
  async function applyTask(op: ApplyOp, scope: string, id: string) {
    if (!portableProject(scope)) return entryResult(op, 'unavailable');
    const candidates = projects(scope);
    if (!candidates.length) return entryResult(op, 'unavailable');
    let value = null;
    if (op.type === 'put') {
      try {
        const { runsOn, enabled, ...input } = parseJsonItem(op.item, definition);
        if (input.id !== id || (enabled && !runsOn)) return entryResult(op, 'invalid');
        value = { input, runsOn, enabled };
      } catch { return entryResult(op, 'invalid'); }
    }
    const matches = await find(scope, id);
    const project = target(matches, candidates[0]);
    if (!project) return entryResult(op, 'unavailable');
    if (value) await deleted.reopen(project, { scope, id });
    const result = await store.importScheduledTask(project, id, value,
      task => (task ? revision(itemOf(task)) : null) === op.expectedRevision,
      task => op.type === 'put' && revision(itemOf(task)) === revision(op.item),
      () => identity.storageIdOf(project) === scope);
    if (result === 'applied') {
      if (value) await deleted.forgetPresent(project, { scope, id });
      const before = matches[0]?.task;
      const after = (await store.listSyncTasks(project)).find(task => task.id === id);
      if (before?.targetSessionId && before.enabled && !after?.enabled) await scheduler.cancelWaitingPrompt(project, id);
      await scheduler.syncProject(project);
    }
    return entryResult(op, result);
  }
  const adapter: ReturnType<typeof Factory> = {
    ...knowledge.knowledgeDefaults, namespace: 'tasks', upload: { mode: 'debounce', ms: 5000 }, scopeOf,
    release: () => store.configureTaskSyncDevice(null),
    recordedDeletes: {
      matches: key => scopeOf(key) !== 'loops',
      forget: keys => deleted.forget(keys.flatMap(key => {
        const [scope, id] = keyParts(key);
        return scope && id ? [{ scope, id }] : [];
      })),
    },
    merge(input) {
      if (scopeOf(input.key) === 'loops') return mergeLoop(input);
      const merged = knowledge.mergeRecords(input, item => {
        const { enabled, runsOn, ...rest } = parseJsonItem(item, record);
        return { ...rest, activation: { enabled: enabled ?? false, runsOn: runsOn ?? null } };
      });
      if (!merged) return { type: 'take-remote' };
      const { activation: choice, ...rest } = merged;
      const selected = owner(state(input.base), state(input.local.item), state(input.remote.item), devices);
      return { type: 'merged', item: jsonItem({ ...rest, ...selected ?? activation.parse(choice) }) };
    },
    async list() {
      const listing: Listing = { scopes: [], items: [] };
      await knowledge.listedScope(listing, 'loops', loops.list, ({ name, fingerprint }) => fingerprint ? { id: name, fingerprint } : null);
      const saved = await deleted.list();
      const checked = new Set(saved.checkedProjects);
      const adopted: DeletedTask[] = [];
      const scanned: string[] = [];
      const holders = new Map<string, string>();
      const unread = new Set<string>();
      for (const scope of identity.identityIds()) {
        const counts = new Map<string, number>();
        const scan: Scan = { projects: [], loops: [] };
        unread.add(scope);
        await knowledge.listedScope(listing, scope, async () => {
          const values = await load(scope, scan);
          unread.delete(scope);
          for (const { project, task: { id } } of values) {
            counts.set(id, (counts.get(id) ?? 0) + 1);
            const key = keyOf({ scope, id });
            if (key) holders.set(key, project);
          }
          return values;
        }, ({ task }) => counts.get(task.id) === 1
          ? { id: task.id, fingerprint: revision(itemOf(task)), machineBound: !portable(task) } : null);
        if (unread.has(scope) || !portableProject(scope)) continue;
        adopted.push(...adopt(scan.loops, checked, counts, scope));
        scanned.push(...scan.projects.filter(project => !checked.has(project)));
      }
      saved.deleted.push(...await deleted.record(adopted, scanned));
      const records = saved.deleted.map(task => ({ task, key: keyOf(task) }));
      await deleted.forget(records.filter(entry => entry.key === null).map(entry => entry.task));
      listing.deletedKeys = [];
      for (const { task, key } of records) {
        if (key === null) continue;
        const holder = holders.get(key);
        if (holder !== undefined) await deleted.forgetPresent(holder, task);
        else if (!unread.has(task.scope)) listing.deletedKeys.push(key);
      }
      return listing;
    },
    async read(key) {
      const [scope, id] = keyParts(key);
      if (scope === 'loops' && id) {
        const bytes = await loops.read(id);
        if (bytes) return knowledge.withRevision(fileItem(bytes));
      } else if (scope && id) {
        const matches = await find(scope, id);
        if (matches.length === 1 && matches[0]) return knowledge.withRevision(itemOf(matches[0].task));
      }
      throw new Error('Task definition is unavailable');
    },
    apply: ops => knowledge.applyEntries(ops, async op => {
      const [scope, id, ...extra] = keyParts(op.key);
      if (!scope || !id || extra.length) return entryResult(op, 'invalid');
      if (scope !== 'loops') return applyTask(op, scope, id);
      const bytes = op.type === 'put' ? op.item.body : null;
      if (op.type === 'put' && revision(fileItem(op.item.body)) !== revision(op.item)) return entryResult(op, 'invalid');
      const result = await loops.importFile(id, bytes, current =>
        (current ? revision(fileItem(current)) : null) === op.expectedRevision);
      if (result === 'applied') await scheduler.syncAllProjects();
      return entryResult(op, result);
    }),
    watch: notify => knowledge.watchTogether(notify, store.subscribeTasks, identity.subscribe,
      dirty => watchFolder(loops.root, dirty, async () => JSON.stringify(await loops.list()))),
    snapshot: dir => knowledge.snapshotItems(adapter, dir),
  };
  return adapter;
};
