import { logicalKey } from '@openchamber/account-core';
import { z } from 'zod';

import type { ScheduledTask } from '../../projects/contracts.js';
import type { DeletedTask } from '../../projects/deleted-task-records.js';
import { createPersonalLoopFiles } from '../../scheduled-tasks/personal-loop-files.js';
import type { ApplyOp, ItemBody, Listing, MergeResult } from '../contracts.js';
import type { AccountSyncAdapter } from './index.js';
import { applyEntries, entryId, entryResult, keyParts, knowledgeDefaults, listedScope, mergeRecords, portableProject, projectsFor, revision, snapshotItems, watchTogether, withRevision } from './knowledge-support.js';
import { mergeLoop } from './loop-merge.js';
import type { AccountSyncServices } from './services.js';
import { fileItem, jsonItem, MAX_ITEM_BYTES, parseJsonItem, watchFolder } from './support.js';

const taskSchema = z.strictObject({
  id: entryId, name: entryId, enabled: z.boolean(), runsOn: entryId.nullable(),
  schedule: z.record(z.string(), z.json()), execution: z.record(z.string(), z.json()),
  runInWorktree: z.literal(true).optional(), baseBranch: entryId.optional(),
});
const taskRecord = z.record(z.string(), z.json());
const activationSchema = z.object({ enabled: z.boolean().default(false), runsOn: entryId.nullable().default(null) });
const activationOf = (item: ItemBody | null) => item && activationSchema.parse(parseJsonItem(item, taskRecord));
const scopeOf = (key: string) => keyParts(key)[0] ?? '';

type ScopeScan = { projects: string[]; loops: { project: string; id: string }[] };
type Services = Pick<AccountSyncServices, 'projectConfigRuntime' | 'projectIdentityRuntime' | 'scheduledTasksRuntime' | 'homeDir' | 'deviceId'>;
type PortableTask = Pick<ScheduledTask, 'id' | 'name' | 'schedule' | 'execution' | 'enabled' | 'runInWorktree' | 'baseBranch'> & { runsOn: string | null };

export const createTasksSyncAdapter = ({ projectConfigRuntime: store, projectIdentityRuntime: identity, scheduledTasksRuntime: scheduler, homeDir, deviceId }: Services, previousDeviceIds: string[] = []): AccountSyncAdapter => {
  const loops = createPersonalLoopFiles(homeDir, MAX_ITEM_BYTES);
  store.configureTaskSyncDevice(deviceId, previousDeviceIds);
  const ownDevices = new Set([...previousDeviceIds, deviceId]);
  const pauseMayBeClaim = (baseOwner: string | null, pausedHere: boolean) => baseOwner === null || ownDevices.has(baseOwner) === pausedHere;
  void scheduler.syncAllProjects().catch((error) => console.warn('[account-sync] tasks were not refreshed for this device:', error instanceof Error ? error.message : error));
  const itemOf = (task: ScheduledTask) => {
    const definition: PortableTask = {
      id: task.id, name: task.name, schedule: task.schedule, execution: task.execution,
      enabled: task.syncEnabled ?? task.enabled,
      runsOn: task.runsOn ?? (task.enabled ? deviceId : null),
    };
    if (task.runInWorktree) definition.runInWorktree = true;
    if (task.baseBranch) definition.baseBranch = task.baseBranch;
    return jsonItem(definition);
  };
  const load = async (scope: string, seen?: ScopeScan) => {
    const matches = [];
    for (const project of projectsFor(identity, scope)) {
      for (const task of await store.listSyncTasks(project)) {
        if (!task.loopFile) matches.push({ project, task });
        else if (store.ownsScheduledTask(task)) seen?.loops.push({ project, id: task.id });
      }
      seen?.projects.push(project);
    }
    return matches;
  };
  const tasksOf = (keys: string[]) => keys.map((key) => keyParts(key)).flatMap(([scope, id]) => (scope && id ? [{ scope, id }] : []));
  const recordKey = ({ scope, id }: DeletedTask) => {
    try {
      return portableProject(scope) && id === id.normalize('NFC') ? logicalKey(...scope.split('/'), id) : null;
    } catch {
      return null;
    }
  };
  const portable = (task: ScheduledTask) => !task.targetSessionId || task.execution.useDefaults || Boolean(task.execution.providerID && task.execution.modelID);
  const applyTask = async (op: ApplyOp, scope: string, id: string) => {
    if (!portableProject(scope)) return entryResult(op, 'unavailable');
    const projects = projectsFor(identity, scope);
    if (!projects.length) return entryResult(op, 'unavailable');
    let value = null;
    if (op.type === 'put') {
      try {
        const { runsOn, enabled, ...input } = parseJsonItem(op.item, taskSchema);
        if (input.id !== id || (enabled && !runsOn)) return entryResult(op, 'invalid');
        value = { input, runsOn, enabled };
      } catch {
        return entryResult(op, 'invalid');
      }
    }
    const found = (await load(scope)).filter(({ task }) => task.id === id);
    if (found.length > 1 || (found[0] && !portable(found[0].task))) return entryResult(op, 'unavailable');
    const project = found[0]?.project ?? projects[0];
    if (!project) return entryResult(op, 'unavailable');
    if (op.type === 'put') await store.deletedTasks.reopen(project, { scope, id });
    const result = await store.importScheduledTask(project, id, value,
      (task) => (task ? revision(itemOf(task)) : null) === op.expectedRevision,
      (task) => op.type === 'put' && revision(itemOf(task)) === revision(op.item),
      () => identity.storageIdOf(project) === scope);
    if (result === 'applied') {
      if (op.type === 'put') await store.deletedTasks.forgetPresent(project, { scope, id });
      const previous = found[0]?.task;
      const next = (await store.listSyncTasks(project)).find((task) => task.id === id);
      if (previous?.targetSessionId && previous.enabled && !next?.enabled) await scheduler.cancelWaitingPrompt(project, id);
      await scheduler.syncProject(project);
    }
    return entryResult(op, result);
  };
  const applyLoop = async (op: ApplyOp, name: string) => {
    const item = op.type === 'put' ? fileItem(op.item.body) : null;
    if (op.type === 'put' && item && revision(item) !== revision(op.item)) return entryResult(op, 'invalid');
    const result = await loops.importFile(name, item?.body ?? null,
      (current) => (current ? revision(fileItem(current)) : null) === op.expectedRevision);
    if (result === 'applied') await scheduler.syncAllProjects();
    return entryResult(op, result);
  };
  const adapter: AccountSyncAdapter = {
    release: () => store.configureTaskSyncDevice(null),
    ...knowledgeDefaults, namespace: 'tasks', upload: { mode: 'debounce', ms: 5000 }, scopeOf,
    recordedDeletes: {
      matches: (key) => scopeOf(key) !== 'loops',
      forget: (keys) => store.deletedTasks.forget(tasksOf(keys)),
    },
    merge(input): MergeResult {
      if (scopeOf(input.key) !== 'loops') {
        const merged = mergeRecords(input, (item) => {
          const { enabled, runsOn, ...definition } = parseJsonItem(item, taskRecord);
          return { ...definition, activation: { enabled: enabled ?? false, runsOn: runsOn ?? null } };
        });
        if (!merged) return { type: 'take-remote' };
        const { activation, ...definition } = merged;
        const [before, here, there] = [input.base, input.local.item, input.remote.item].map(activationOf);
        const onlyOneEnabled = before?.enabled === false && here && there && here.enabled !== there.enabled;
        const keepEnabled = onlyOneEnabled && pauseMayBeClaim(before.runsOn, there.enabled);
        const owner = keepEnabled ? (here.enabled ? here : there) : activationSchema.parse(activation);
        return { type: 'merged', item: jsonItem({ ...definition, ...owner }) };
      }
      return mergeLoop(input);
    },
    async list() {
      const listing: Listing = { scopes: [], items: [] };
      await listedScope(listing, 'loops', loops.list, ({ name, fingerprint }) => fingerprint ? { id: name, fingerprint } : null);
      const recorded = await store.deletedTasks.list();
      const checked = new Set(recorded.checkedProjects);
      const adopted: DeletedTask[] = [];
      const scanned: string[] = [];
      const holders = new Map<string, string>();
      const unread = new Set<string>();
      for (const scope of identity.identityIds()) {
        const counts = new Map<string, number>();
        const seen: ScopeScan = { projects: [], loops: [] };
        let loaded = false;
        await listedScope(listing, scope, async () => {
          const found = await load(scope, seen);
          loaded = true;
          for (const { project, task } of found) {
            counts.set(task.id, (counts.get(task.id) ?? 0) + 1);
            const key = recordKey({ scope, id: task.id });
            if (key) holders.set(key, project);
          }
          return found.map(({ task }) => task);
        }, (entry) => counts.get(entry.id) === 1 ? { id: entry.id, fingerprint: revision(itemOf(entry)), machineBound: !portable(entry) } : null);
        if (!loaded) unread.add(scope);
        if (!loaded || !portableProject(scope)) continue;
        for (const { project, id } of seen.loops) if (!checked.has(project) && !counts.has(id) && !id.startsWith('loop:')) adopted.push({ scope, id });
        scanned.push(...seen.projects.filter((project) => !checked.has(project)));
      }
      recorded.deleted.push(...await store.deletedTasks.record(adopted, scanned));
      const keyed = recorded.deleted.map((task) => ({ task, key: recordKey(task) }));
      await store.deletedTasks.forget(keyed.filter(({ key }) => key === null).map(({ task }) => task));
      for (const { task, key } of keyed) {
        const holder = key === null ? undefined : holders.get(key);
        if (holder !== undefined) await store.deletedTasks.forgetPresent(holder, task);
      }
      listing.deletedKeys = keyed.flatMap(({ task, key }) => (key === null || holders.has(key) || unread.has(task.scope) ? [] : [key]));
      return listing;
    },
    async read(key) {
      const [scope, id] = keyParts(key);
      if (scope && id) {
        if (scope === 'loops') {
          const bytes = await loops.read(id);
          if (bytes) return withRevision(fileItem(bytes));
        } else {
          const found = (await load(scope)).filter(({ task }) => task.id === id);
          if (found.length === 1 && found[0]) return withRevision(itemOf(found[0].task));
        }
      }
      throw new Error('Task definition is unavailable');
    },
    apply: (ops) => applyEntries(ops, async (op) => {
      const [scope, id, ...extra] = keyParts(op.key);
      if (!scope || !id || extra.length) return entryResult(op, 'invalid');
      return scope === 'loops' ? applyLoop(op, id) : applyTask(op, scope, id);
    }),
    watch: (markDirty) => watchTogether(markDirty, store.subscribeTasks, identity.subscribe,
      (dirty) => watchFolder(loops.root, dirty, async () => JSON.stringify(await loops.list()))),
    snapshot: (dir) => snapshotItems(adapter, dir),
  };
  return adapter;
};
