import path from 'node:path';

import type { ProjectContextDependencies, ProjectNote, ProjectTodo, StoredContext, StoredPlan } from './contracts.js';
import { PROJECT_NOTE_MAX_ITEMS, PROJECT_PLAN_MAX_ITEMS, PROJECT_TODO_MAX_ITEMS } from './contracts.js';
import { readPlanFile } from './plan-file.js';
import { notesInput, planLinksInput, todosInput, withPlanUnlinked, withoutKey } from './stored-inputs.js';

type PersonalPlan = { plan: StoredPlan; raw: string };
type ContextEntry = ProjectNote | ProjectTodo;
type ContextKind = 'notes' | 'todos';
type ImportResult = 'changed' | 'applied' | 'unavailable' | 'invalid' | 'missing-dependency';
type Condition<Entry> = (entry: Entry | null) => boolean;

type Dependencies = {
  fsPromises: ProjectContextDependencies['fsPromises'];
  readLocalContext(projectId: string): Promise<StoredContext>;
  notesTodosFileFor(projectId: string): Promise<string | null | undefined>;
  plansDirFor(projectId: string): string;
  withWriteLock<T>(projectId: string, run: () => Promise<T>): Promise<T>;
  withContextLock<T>(projectId: string, run: () => Promise<T>): Promise<T>;
  writePersonalContext(projectId: string, context: StoredContext): Promise<void>;
  planExists(projectId: string, context: StoredContext, planId: string): Promise<boolean>;
  assertTodoGraph(previous: ProjectTodo[], next: ProjectTodo[]): void;
};

const replace = <Entry extends { id: string }>(entries: Entry[], id: string, value: Entry | null) => {
  const index = entries.findIndex((entry) => entry.id === id);
  if (index < 0) return value ? [...entries, value] : entries;
  return value ? entries.map((entry) => entry.id === id ? value : entry) : entries.filter((entry) => entry.id !== id);
};

export const createContextImports = (deps: Dependencies) => {
  const atomicPlanWrite = async (file: string, raw: string) => {
    await deps.fsPromises.mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.tmp-${crypto.randomUUID()}`;
    try {
      await deps.fsPromises.writeFile(temporary, raw, { flag: 'wx' });
      await deps.fsPromises.rename(temporary, file);
    } finally {
      await deps.fsPromises.rm(temporary, { force: true });
    }
  };
  const loadPlan = async (projectId: string, plan: StoredPlan): Promise<PersonalPlan> => {
    const raw = await readPlanFile(deps.fsPromises, path.join(deps.plansDirFor(projectId), plan.file));
    if (raw === null) throw new Error('Personal plan file is unavailable');
    return { plan, raw };
  };
  const readPersonalEntries = (projectId: string, kind: ContextKind) => deps.withWriteLock(projectId, async () => {
    if (await deps.notesTodosFileFor(projectId)) return null;
    return (await deps.readLocalContext(projectId))[kind];
  });
  const listPersonalPlans = (projectId: string) => deps.withContextLock(projectId, async () => {
    const { plans } = await deps.readLocalContext(projectId);
    const dir = deps.plansDirFor(projectId);
    return Promise.all(plans.filter((plan) => !plan.shared).map(async (plan) => {
      try {
        const stat = await deps.fsPromises.lstat(path.join(dir, plan.file), { bigint: true });
        const stamp = stat.isFile() ? `${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}` : null;
        return { plan, stamp };
      } catch {
        return { plan, stamp: null };
      }
    }));
  });
  const readPersonalPlan = (projectId: string, id: string) => deps.withContextLock(projectId, async () => {
    const { plans } = await deps.readLocalContext(projectId);
    const plan = plans.find((entry) => entry.id === id && !entry.shared);
    return plan ? loadPlan(projectId, plan) : null;
  });
  const importPersonalEntry = (projectId: string, kind: ContextKind, id: string, value: ContextEntry | null,
    matches: Condition<ContextEntry>, targetStillMatches: () => boolean): Promise<ImportResult> => deps.withWriteLock(projectId, async () => {
    if (!targetStillMatches() || await deps.notesTodosFileFor(projectId)) return 'unavailable';
    const current = await deps.readLocalContext(projectId);
    const entries: ContextEntry[] = current[kind];
    if (!matches(entries.find((entry) => entry.id === id) ?? null)) return 'changed';
    if (value && value.id !== id) return 'invalid';
    const input = replace(entries, id, value);
    if (kind === 'notes') {
      const notes = notesInput.parse([input, 0]);
      if (input.length > PROJECT_NOTE_MAX_ITEMS || notes.length !== input.length) return 'invalid';
      await deps.writePersonalContext(projectId, { ...current, notes });
    } else {
      const todos = todosInput.parse([input, 0]);
      if (input.length > PROJECT_TODO_MAX_ITEMS || todos.length !== input.length) return 'invalid';
      const entry = todos.find((todo) => todo.id === id);
      if (entry?.planId && !await deps.planExists(projectId, current, entry.planId)) return 'missing-dependency';
      if (entry?.dependsOn?.some((target) => !todos.some((todo) => todo.id === target))) return 'missing-dependency';
      if (!entry && todos.some((todo) => todo.dependsOn?.includes(id))) return 'missing-dependency';
      try {
        deps.assertTodoGraph(current.todos, todos);
      } catch {
        return 'invalid';
      }
      await deps.writePersonalContext(projectId, { ...current, todos });
    }
    return 'applied';
  });
  const importPersonalPlan = (projectId: string, id: string, value: PersonalPlan | null,
    matches: Condition<PersonalPlan>, targetStillMatches: () => boolean): Promise<ImportResult> => deps.withContextLock(projectId, async () => {
    if (!targetStillMatches()) return 'unavailable';
    const current = await deps.readLocalContext(projectId);
    const existing = current.plans.find((entry) => entry.id === id);
    if (existing?.shared || id.startsWith('shared:')) return 'unavailable';
    const previous = existing ? await loadPlan(projectId, existing) : null;
    if (!matches(previous)) return 'changed';
    if (value && (value.plan.id !== id || value.plan.shared)) return 'invalid';
    const input = replace(current.plans, id, value?.plan ?? null);
    const plans = planLinksInput.parse([input, 0]);
    if (input.length > PROJECT_PLAN_MAX_ITEMS || plans.length !== input.length) return 'invalid';
    if (!value) {
      if (!existing) return 'applied';
      await deps.writePersonalContext(projectId, { ...withPlanUnlinked(current, id), plans, planSessions: withoutKey(current.planSessions, id) });
      await deps.fsPromises.rm(path.join(deps.plansDirFor(projectId), existing.file), { force: true });
      return 'applied';
    }

    const file = path.join(deps.plansDirFor(projectId), value.plan.file);
    const content = await readPlanFile(deps.fsPromises, file);
    if (existing?.file === value.plan.file && content !== previous?.raw) return 'changed';
    if (existing?.file !== value.plan.file && content !== value.raw) {
      const taken = await deps.fsPromises.lstat(file).then(() => true, (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return false;
      });
      if (taken) return 'invalid';
    }
    if (content !== value.raw) await atomicPlanWrite(file, value.raw);
    try {
      await deps.writePersonalContext(projectId, { ...current, plans });
    } catch (error) {
      if (content !== value.raw && await readPlanFile(deps.fsPromises, file) === value.raw) {
        if (content === null) await deps.fsPromises.rm(file, { force: true });
        else await atomicPlanWrite(file, content);
      }
      throw error;
    }
    return 'applied';
  });
  return { readPersonalEntries, listPersonalPlans, readPersonalPlan, importPersonalEntry, importPersonalPlan };
};
