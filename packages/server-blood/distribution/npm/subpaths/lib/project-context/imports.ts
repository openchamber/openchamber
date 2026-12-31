import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { binding } from '../../native.js';
import { hasErrorCode } from '../guests/input-guards.js';
import { readPlanFile } from './plan-file.js';
import { notesInput, todosInput, planLinksInput, withPlanUnlinked, withoutKey } from './stored-inputs.js';
import type { createContextImports as Create } from '../../../contracts/lib/project-context/imports.js';
import type { ProjectTodo, StoredPlan, ProjectNote } from '../../../contracts/lib/project-context/contracts.js';

type API = ReturnType<typeof Create>;
type Row = ProjectNote | ProjectTodo | StoredPlan;
const replace = binding<<T extends Row>(entries: Row[], id: string, value: Row | null,
  schema: { parse(input: [Row[], number]): T[] }) => T[] | null>('spaces.contextReplace');
const connected = binding<(items: ProjectTodo[], id: string, item?: ProjectTodo) => boolean>('spaces.contextConnected');

export const createContextImports: typeof Create = deps => {
  const { fsPromises: fs } = deps;
  async function write(file: string, raw: string) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.tmp-${randomUUID()}`;
    try {
      await fs.writeFile(temporary, raw, { flag: 'wx' });
      await fs.rename(temporary, file);
    } finally { await fs.rm(temporary, { force: true }); }
  }
  async function load(project: string, plan: StoredPlan) {
    const raw = await readPlanFile(fs, path.join(deps.plansDirFor(project), plan.file));
    if (raw === null) throw new Error('Personal plan file is unavailable');
    return { plan, raw };
  }
  const readPersonalEntries: API['readPersonalEntries'] = (project, kind) => deps.withWriteLock(project, async () => {
    if (await deps.notesTodosFileFor(project)) return null;
    return (await deps.readLocalContext(project))[kind];
  });
  const listPersonalPlans: API['listPersonalPlans'] = project => deps.withContextLock(project, async () => {
    const { plans } = await deps.readLocalContext(project);
    const dir = deps.plansDirFor(project);
    return Promise.all(plans.filter(entry => !entry.shared).map(async plan => {
      try {
        const info = await fs.lstat(path.join(dir, plan.file), { bigint: true });
        const stamp = info.isFile() ? `${info.ino}:${info.mtimeNs}:${info.ctimeNs}:${info.size}` : null;
        return { plan, stamp };
      } catch { return { plan, stamp: null }; }
    }));
  });
  const readPersonalPlan: API['readPersonalPlan'] = (project, id) => deps.withContextLock(project, async () => {
    const { plans } = await deps.readLocalContext(project);
    const entry = plans.find(plan => plan.id === id && !plan.shared);
    return entry ? load(project, entry) : null;
  });
  const importPersonalEntry: API['importPersonalEntry'] = (project, kind, id, value, matches, available) =>
    deps.withWriteLock(project, async () => {
      if (!available() || await deps.notesTodosFileFor(project)) return 'unavailable';
      const current = await deps.readLocalContext(project);
      if (!matches(current[kind].find(entry => entry.id === id) ?? null)) return 'changed';
      if (kind === 'notes') {
        const notes = replace(current.notes, id, value, notesInput);
        if (!notes) return 'invalid';
        await deps.writePersonalContext(project, { ...current, notes });
      } else {
        const todos = replace(current.todos, id, value, todosInput);
        if (!todos) return 'invalid';
        const item = todos.find(todo => todo.id === id);
        if (item?.planId && !await deps.planExists(project, current, item.planId)) return 'missing-dependency';
        if (!connected(todos, id, item)) return 'missing-dependency';
        try { deps.assertTodoGraph(current.todos, todos); } catch { return 'invalid'; }
        await deps.writePersonalContext(project, { ...current, todos });
      }
      return 'applied';
    });
  const importPersonalPlan: API['importPersonalPlan'] = (project, id, value, matches, available) =>
    deps.withContextLock(project, async () => {
      if (!available()) return 'unavailable';
      const current = await deps.readLocalContext(project);
      const existing = current.plans.find(plan => plan.id === id);
      if (existing?.shared || id.startsWith('shared:')) return 'unavailable';
      const previous = existing ? await load(project, existing) : null;
      if (!matches(previous)) return 'changed';
      if (value?.plan.shared) return 'invalid';
      const plans = replace(current.plans, id, value?.plan ?? null, planLinksInput);
      if (!plans) return 'invalid';
      if (!value) {
        if (existing) {
          const planSessions = withoutKey(current.planSessions, id);
          await deps.writePersonalContext(project, { ...withPlanUnlinked(current, id), plans, planSessions });
          await fs.rm(path.join(deps.plansDirFor(project), existing.file), { force: true });
        }
        return 'applied';
      }
      const file = path.join(deps.plansDirFor(project), value.plan.file);
      const content = await readPlanFile(fs, file);
      const changed = content !== value.raw;
      if (existing?.file === value.plan.file) {
        if (content !== previous?.raw) return 'changed';
      } else if (changed) {
        try { await fs.lstat(file); return 'invalid'; } catch (error) {
          if (!hasErrorCode(error) || error.code !== 'ENOENT') throw error;
        }
      }
      if (changed) await write(file, value.raw);
      try { await deps.writePersonalContext(project, { ...current, plans }); } catch (error) {
        if (changed && await readPlanFile(fs, file) === value.raw) {
          if (content === null) await fs.rm(file, { force: true });
          else await write(file, content);
        }
        throw error;
      }
      return 'applied';
    });
  return { readPersonalEntries, listPersonalPlans, readPersonalPlan, importPersonalEntry, importPersonalPlan };
};
