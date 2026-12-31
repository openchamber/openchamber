import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/projects/deleted-task-records.js';
import type { DeletedTask } from '../../../contracts/lib/projects/deleted-task-records.js';
export type { DeletedTask };

const text = z.string();
const schema = z.object({
  version: z.literal(1), deleted: z.array(z.tuple([text, text])),
  pending: z.array(z.tuple([text, text, text])).default([]), checkedProjects: z.array(text).default([]),
});
type Stored = z.output<typeof schema>;
type TaskList = Awaited<ReturnType<Parameters<typeof API.createDeletedTaskRecords>[1]['readTasks']>>;
const remove = binding<(store: Stored, excluded: Set<string>) => boolean>('spaces.forgetTasks');
const pair = ({ scope, id }: DeletedTask): [string, string] => [scope, id];
const key = (task: DeletedTask) => JSON.stringify(pair(task));
const exclude = (store: Stored, tasks: DeletedTask[]) => remove(store, new Set(tasks.map(key)));
const holds = (tasks: TaskList, id: string) => tasks?.some(task => task.id === id && !task.loopFile);
async function attempt<T>(work: () => Promise<T>, fallback: T) {
  try { return await work(); }
  catch (error) {
    console.warn('[account-sync] deleted task records were not updated:', error instanceof Error ? error.message : error);
    return fallback;
  }
}
export const createDeletedTaskRecords: typeof API.createDeletedTaskRecords = (file, {
  read, write, lock, lockProject, readTasks, mayBeSynced, storageIdOf,
}) => {
  const load = async () => schema.parse(await read(file, ['ENOENT'], true) ?? { version: 1, deleted: [] });
  const edit = (change: (state: Stored) => boolean) => lock('deleted-tasks', file, async () => {
    const state = await load();
    if (change(state)) await write(file, state);
  });
  const begin = (project: string, tasks: DeletedTask[]) => edit(state => {
    exclude(state, tasks);
    for (const task of tasks) state.pending.push([project, task.scope, task.id]);
    return true;
  });
  async function reopen(project: string, task: DeletedTask) {
    const state = await load();
    if (!state.deleted.some(([scope, id]) => scope === task.scope && id === task.id)) {
      return state.pending.some(([, scope, id]) => scope === task.scope && id === task.id);
    }
    await begin(project, [task]);
    return true;
  }
  async function forget(tasks: DeletedTask[]) {
    if (tasks.length) await edit(state => exclude(state, tasks));
  }
  const settle = (project: string) => lockProject(project, async () => {
    const tasks = await readTasks(project);
    await edit(state => {
      const known = new Set(state.deleted.map(row => JSON.stringify(row)));
      const count = state.pending.length;
      state.pending = state.pending.filter(([owner, scope, id]) => {
        if (owner !== project) return true;
        if (tasks && !holds(tasks, id) && !known.has(key({ scope, id }))) state.deleted.push([scope, id]);
        return false;
      });
      return count !== state.pending.length;
    });
  });
  return {
    forget, reopen,
    forgetPresent: (project, task) => lockProject(project, async () => {
      if (holds(await readTasks(project), task.id)) await forget([task]);
    }),
    async list() {
      const projects = new Set((await load()).pending.map(([project]) => project));
      for (const project of projects) await attempt(() => settle(project), undefined);
      const { deleted, checkedProjects } = await load();
      return { deleted: deleted.map(([scope, id]) => ({ scope, id })), checkedProjects };
    },
    async record(tasks, projects = []) {
      const added: DeletedTask[] = [];
      if (!tasks.length && !projects.length) return added;
      await edit(state => {
        const seen = new Set(state.deleted.map(row => JSON.stringify(row)));
        const unique = new Map(tasks.map(task => [key(task), task]));
        for (const [id, task] of unique) if (!seen.has(id)) added.push(task);
        const fresh = [...new Set(projects)].filter(project => !state.checkedProjects.includes(project));
        state.deleted.push(...added.map(pair));
        state.checkedProjects.push(...fresh);
        return added.length + fresh.length > 0;
      });
      return added;
    },
    async recordTasks(project, tasks, change) {
      const gone = tasks.filter(task => !task.loopFile && mayBeSynced(task)).map(({ id }) => ({ scope: storageIdOf(project), id }));
      if (!gone.length) return change();
      await begin(project, gone);
      try { await change(); }
      catch (error) { await attempt(() => forget(gone), undefined); throw error; }
      await attempt(() => edit(state => {
        exclude(state, gone);
        state.deleted.push(...gone.map(pair));
        return true;
      }), undefined);
    },
    async saveTask(project, id, change) {
      const task = { scope: storageIdOf(project), id };
      const recorded = await attempt(() => reopen(project, task), true);
      await change();
      if (recorded) await attempt(() => forget([task]), undefined);
    },
  };
};
