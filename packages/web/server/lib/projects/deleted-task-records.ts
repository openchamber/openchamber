import { z } from 'zod';

import type { ScheduledTask, SharedProjectDocument } from './contracts.js';

export type DeletedTask = { scope: string; id: string };

type Stored = { version: 1; deleted: [string, string][]; pending: [string, string, string][]; checkedProjects: string[] };
type StoredTask = Pick<ScheduledTask, 'id' | 'loopFile' | 'runsOn' | 'syncEnabled' | 'takenOver'>;
type Dependencies = {
  read(filePath: string, missingCodes: string[], strict: boolean): Promise<SharedProjectDocument | null>;
  write(filePath: string, document: SharedProjectDocument): Promise<void>;
  lock<Result>(key: string, filePath: string, mutate: () => Promise<Result>): Promise<Result>;
  lockProject(projectID: string, mutate: () => Promise<void>): Promise<void>;
  readTasks(projectID: string): Promise<StoredTask[] | null>;
  mayBeSynced(task: StoredTask): boolean;
  storageIdOf(projectID: string): string;
};

const storedSchema = z.object({
  version: z.literal(1),
  deleted: z.array(z.tuple([z.string(), z.string()])),
  pending: z.array(z.tuple([z.string(), z.string(), z.string()])).default([]),
  checkedProjects: z.array(z.string()).default([]),
});

const keyOf = ({ scope, id }: DeletedTask) => JSON.stringify([scope, id]);
const without = (stored: Stored, tasks: DeletedTask[]): Stored => {
  const gone = new Set(tasks.map(keyOf));
  return {
    ...stored,
    deleted: stored.deleted.filter(([scope, id]) => !gone.has(keyOf({ scope, id }))),
    pending: stored.pending.filter(([, scope, id]) => !gone.has(keyOf({ scope, id }))),
  };
};
const holds = (tasks: StoredTask[] | null, taskID: string) => tasks?.some(({ id, loopFile }) => id === taskID && !loopFile) === true;
const attempt = async <Result>(run: () => Promise<Result>, fallback: Result): Promise<Result> => {
  try {
    return await run();
  } catch (error) {
    console.warn('[account-sync] deleted task records were not updated:', error instanceof Error ? error.message : error);
    return fallback;
  }
};

export const createDeletedTaskRecords = (filePath: string, { read, write, lock, lockProject, readTasks, mayBeSynced, storageIdOf }: Dependencies) => {
  const load = async (): Promise<Stored> => {
    const document = await read(filePath, ['ENOENT'], true);
    return document ? storedSchema.parse(document) : { version: 1, deleted: [], pending: [], checkedProjects: [] };
  };
  const update = (change: (stored: Stored) => Stored | null) => lock('deleted-tasks', filePath, async () => {
    const next = change(await load());
    if (next) await write(filePath, next);
  });
  const settle = async () => {
    for (const projectID of new Set((await load()).pending.map(([project]) => project))) {
      await attempt(() => lockProject(projectID, async () => {
        const tasks = await readTasks(projectID);
        await update((stored) => {
          const own = stored.pending.filter(([project]) => project === projectID).map(([, scope, id]) => ({ scope, id }));
          if (!own.length) return null;
          const gone = tasks ? own.filter(({ id }) => !holds(tasks, id)) : [];
          const known = new Set(stored.deleted.map(([scope, id]) => keyOf({ scope, id })));
          return {
            ...stored,
            pending: stored.pending.filter(([project]) => project !== projectID),
            deleted: [...stored.deleted, ...gone.filter((task) => !known.has(keyOf(task))).map(({ scope, id }): [string, string] => [scope, id])],
          };
        });
      }), undefined);
    }
  };
  const list = async () => {
    await settle();
    const stored = await load();
    return { deleted: stored.deleted.map(([scope, id]) => ({ scope, id })), checkedProjects: stored.checkedProjects };
  };
  const record = async (tasks: DeletedTask[], checkedProjects: string[] = []) => {
    let added: DeletedTask[] = [];
    if (!tasks.length && !checkedProjects.length) return added;
    await update((stored) => {
      const known = new Set(stored.deleted.map(([scope, id]) => keyOf({ scope, id })));
      added = [...new Map(tasks.filter((task) => !known.has(keyOf(task))).map((task) => [keyOf(task), task])).values()];
      const checked = [...new Set(checkedProjects)].filter((project) => !stored.checkedProjects.includes(project));
      if (!added.length && !checked.length) return null;
      return {
        ...stored,
        deleted: [...stored.deleted, ...added.map(({ scope, id }): [string, string] => [scope, id])],
        checkedProjects: [...stored.checkedProjects, ...checked],
      };
    });
    return added;
  };
  const forget = async (tasks: DeletedTask[]) => {
    if (!tasks.length) return;
    await update((stored) => {
      const next = without(stored, tasks);
      return next.deleted.length === stored.deleted.length && next.pending.length === stored.pending.length ? null : next;
    });
  };
  const forgetPresent = (projectID: string, task: DeletedTask) => lockProject(projectID, async () => {
    if (holds(await readTasks(projectID), task.id)) await forget([task]);
  });
  const begin = (projectID: string, tasks: DeletedTask[]) => update((stored) => {
    const next = without(stored, tasks);
    return { ...next, pending: [...next.pending, ...tasks.map(({ scope, id }): [string, string, string] => [projectID, scope, id])] };
  });
  const reopen = async (projectID: string, task: DeletedTask) => {
    const { deleted, pending } = await load();
    if (deleted.some(([scope, id]) => scope === task.scope && id === task.id)) await begin(projectID, [task]);
    else if (!pending.some(([, scope, id]) => scope === task.scope && id === task.id)) return false;
    return true;
  };
  const recordTasks = async (projectID: string, tasks: StoredTask[], change: () => Promise<void>) => {
    const deleted = tasks.filter((task) => !task.loopFile && mayBeSynced(task)).map(({ id }) => ({ scope: storageIdOf(projectID), id }));
    if (!deleted.length) return change();
    await begin(projectID, deleted);
    try {
      await change();
    } catch (error) {
      await attempt(() => forget(deleted), undefined);
      throw error;
    }
    await attempt(() => update((stored) => {
      const next = without(stored, deleted);
      return { ...next, deleted: [...next.deleted, ...deleted.map(({ scope, id }): [string, string] => [scope, id])] };
    }), undefined);
  };
  const saveTask = async (projectID: string, id: string, change: () => Promise<void>) => {
    const task = { scope: storageIdOf(projectID), id };
    const recorded = await attempt(() => reopen(projectID, task), true);
    await change();
    if (recorded) await attempt(() => forget([task]), undefined);
  };
  return { list, record, recordTasks, saveTask, reopen, forget, forgetPresent };
};
