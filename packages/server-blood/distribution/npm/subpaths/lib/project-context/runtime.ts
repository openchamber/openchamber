import { constants } from 'node:fs';
import { binding } from '../../native.js';
import { contextStore, invalid, missingFile } from '../../project-context-store.js';
import { asNonEmptyString, isBoolean, isString } from '../shared/guards.js';
import { createContextImports } from './imports.js';
import { createPlanSummaryCache } from './plan-progress.js';
import { PLAN_FILE_MAX_BYTES, readPlanFile, writePlanFile } from './plan-file.js';
import * as C from './contracts.js';
import * as input from './stored-inputs.js';
import type { ProjectTodo, StoredContext, StoredPlan, NoteInput, TodoInput, ProjectNote, PlanLinks, PublicPlan,
  SharedPlansListing, ProjectContext } from '../../../contracts/lib/project-context/contracts.js';
import type * as API from '../../../contracts/lib/project-context/runtime.js';
export { withProjectContextUserOrigin } from '../../project-context-store.js';

type Runtime = ReturnType<typeof API.createProjectContextRuntime>;
const graph = binding<(prior: ProjectTodo[], next: ProjectTodo[]) => string | null>('spaces.contextEdges');
function assertTodoGraph(prior: ProjectTodo[], next: ProjectTodo[]) {
  const reason = graph(prior, next);
  if (reason) throw invalid(reason);
}
function required(value: string, key: string) {
  const id = asNonEmptyString(value);
  if (!id) throw key === 'todoId' ? invalid('todoId is required') : new Error(`${key} is required`);
  return id;
}
function planIdOf(value: NoteInput | TodoInput) {
  const parsed = input.planIdInput.safeParse(value?.planId);
  if (!parsed.success) throw invalid('planId must be a non-empty string or null');
  return parsed.data;
}
function linksOf(value: TodoInput) {
  const planId = planIdOf(value);
  const deps = input.dependsOnInput.safeParse(value?.dependsOn);
  if (!deps.success) throw invalid('dependsOn must be an array of todo ids');
  return { planId, dependsOn: deps.data && [...new Set(deps.data)] };
}
function bodyOf(value: NoteInput) {
  const body = isString(value?.body) ? value.body.slice(0, C.PROJECT_NOTE_BODY_MAX_LENGTH).trim() : '';
  if (!body) throw new Error('body is required');
  return body;
}
function textOf(value: TodoInput) {
  const text = asNonEmptyString(value?.text);
  if (!text) throw invalid('text is required');
  if (text.length > C.PROJECT_TODO_TEXT_MAX_LENGTH) throw invalid(`text must be at most ${C.PROJECT_TODO_TEXT_MAX_LENGTH} characters`);
  return text;
}
function insert(items: ProjectTodo[], todo: ProjectTodo) {
  const index = todo.completed ? -1 : items.findIndex(item => item.completed);
  return index < 0 ? items.concat(todo) : [...items.slice(0, index), todo, ...items.slice(index)];
}
function sharedFile(id: string) {
  const file = id.startsWith('shared:') && id.slice(7);
  return file && C.PLAN_FILE_PATTERN.test(file) ? file : null;
}
function publicLink({ shared, ...link }: StoredPlan): PublicPlan {
  return { ...link, source: shared ? 'shared' : 'personal' };
}
const replace = <T extends { id: string }>(items: T[], next: T) => items.map(item => item.id === next.id ? next : item);
export const createProjectContextRuntime: typeof API.createProjectContextRuntime = deps => {
  const { fsPromises: fs, path, projectsDirPath, createId = () => crypto.randomUUID(), resolveSharedPlansDir: shared = async () => null } = deps;
  const store = contextStore(deps);
  const { plansDirFor, contextPathFor, notesTodosFileFor, load, save, withWriteLock: lock, changed } = store;
  const summaries = createPlanSummaryCache({ fsPromises: fs, parseTitle: raw => input.parsePlanMarkdown(raw).title });
  const folder = (id: string, plan: StoredPlan) => plan.shared ? shared(id) : plansDirFor(id);
  async function listing(id: string, claimed: Set<string>): Promise<SharedPlansListing> {
    const dir = await shared(id);
    const plans: PublicPlan[] = [];
    if (!dir) return { dir: null, plans };
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(error => { if (missingFile(error)) return []; throw error; });
    for (const entry of entries) {
      const file = entry.name;
      if (!entry.isFile() || !C.PLAN_FILE_PATTERN.test(file) || claimed.has(file)) continue;
      const info = await summaries.summaryOf(path.join(dir, file));
      if (info) plans.push({ id: `shared:${file}`, file, title: info.title, createdAt: Math.round(info.mtimeMs),
        pinned: false, source: 'shared', ...(info.progress && { progress: info.progress }) });
    }
    return { dir, plans: plans.sort((a, b) => b.createdAt - a.createdAt) };
  }
  async function readContext(id: string): Promise<ProjectContext> {
    const { planSessions, ...data } = await load(id);
    const claimed = new Set(data.plans.filter(item => item.shared).map(item => item.file));
    const remote = await listing(id, claimed).catch(C.sharedPlansUnavailable);
    const local = await Promise.all(data.plans.filter(item => !item.shared || remote.dir).map(async item => {
      const plan = publicLink(item);
      const dir = item.shared ? remote.dir : plansDirFor(id);
      const info = dir ? await summaries.summaryOf(path.join(dir, item.file)).catch(() => null) : null;
      return info?.progress ? { ...plan, progress: info.progress } : plan;
    }));
    const plans = [...local, ...remote.plans].map(plan => {
      const session = planSessions[plan.id];
      return session ? { ...plan, session } : plan;
    });
    return { ...data, plans, sharedPlansDir: remote.dir, sharedPlansError: remote.error };
  }
  async function result(id: string, key: string) {
    const context = await readContext(id);
    return { plan: context.plans.find(plan => plan.id === key) ?? null, context };
  }
  async function committed(id: string, link: StoredPlan) {
    const { plan, context } = await result(id, link.id);
    return { plan: plan ?? publicLink(link), context };
  }
  async function planExists(id: string, context: StoredContext, key: string) {
    const file = sharedFile(key);
    if (!file) return context.plans.some(plan => plan.id === key);
    const dir = await shared(id);
    return dir ? fs.lstat(path.join(dir, file)).then(info => info.isFile(), () => false) : false;
  }
  type Entry = PlanLinks & { id: string };
  async function checkLinks(id: string, current: StoredContext, prior: Entry[], next: Entry[]) {
    const known = new Map(prior.map(row => [row.id, row.planId]));
    const checked = new Set<string>();
    for (const row of next) {
      const key = row.planId;
      if (!key || known.get(row.id) === key || checked.has(key)) continue;
      if (!await planExists(id, current, key)) throw invalid(`Plan ${key} not found`);
      checked.add(key);
    }
  }
  type Current = Awaited<ReturnType<typeof load>>;
  async function saveList(id: string, current: Current, todos: ProjectTodo[], check = true) {
    if (check) {
      assertTodoGraph(current.todos, todos);
      await checkLinks(id, current, current.todos, todos);
    }
    const next = { ...current, todos };
    await save(id, next);
    return next;
  }
  const saveTodos: Runtime['saveTodos'] = async (id, values, { store: token } = {}) => {
    const entries = Array.isArray(values) ? values : [];
    for (const row of entries) linksOf(row);
    return lock(id, async () => {
      const now = Date.now();
      const current = await load(id);
      if (token !== undefined && token !== current.notesTodosStore) throw invalid('Notes and todos moved to another store; reload the list', 409);
      const known = new Map(current.todos.map(todo => [todo.id, todo]));
      const merged = entries.map(row => {
        const key = asNonEmptyString(row?.id);
        const existing = key && known.get(key);
        return existing ? { ...row, planId: row.planId === undefined ? existing.planId : row.planId,
          dependsOn: row.dependsOn === undefined ? existing.dependsOn : row.dependsOn } : row;
      });
      return saveList(id, current, input.withoutRemovedDependencies(current.todos, input.todosInput.parse([merged, now])));
    });
  };
  const createTodo: Runtime['createTodo'] = async (id, value) => {
    const text = textOf(value);
    const requested = asNonEmptyString(value?.id);
    const links = linksOf(value);
    return lock(id, async () => {
      const current = await load(id);
      if (current.todos.length >= C.PROJECT_TODO_MAX_ITEMS) throw invalid(`A project can hold at most ${C.PROJECT_TODO_MAX_ITEMS} todos`);
      const key = requested && !current.todos.some(row => row.id === requested) ? requested : createId();
      const todo = input.withLinks({ id: key, text, completed: value.completed === true, createdAt: Date.now() }, links);
      return { todo, context: await saveList(id, current, insert(current.todos, todo)) };
    });
  };
  const updateTodo: Runtime['updateTodo'] = async (id, key, patch) => {
    const target = required(key, 'todoId');
    const links = linksOf(patch);
    if ([patch?.text, patch?.completed, links.planId, links.dependsOn].every(item => item === undefined)) {
      throw invalid('text, completed, planId or dependsOn is required');
    }
    const text = patch.text === undefined ? null : textOf(patch);
    const completed = patch.completed;
    if (completed !== undefined && !isBoolean(completed)) throw invalid('completed must be a boolean');
    return lock(id, async () => {
      const current = await load(id);
      const existing = current.todos.find(row => row.id === target);
      if (!existing) throw invalid('Todo not found', 404);
      const next = input.withLinks({ ...existing }, links);
      if (text !== null) next.text = text;
      if (completed !== undefined) next.completed = completed;
      return saveList(id, current, next.completed === existing.completed ? replace(current.todos, next)
        : insert(current.todos.filter(row => row.id !== target), next));
    });
  };
  const deleteTodo: Runtime['deleteTodo'] = async (id, key) => {
    const target = required(key, 'todoId');
    return lock(id, async () => {
      const current = await load(id);
      const kept = current.todos.filter(row => row.id !== target);
      if (kept.length === current.todos.length) throw invalid('Todo not found', 404);
      return saveList(id, current, input.withoutRemovedDependencies(current.todos, kept), false);
    });
  };
  async function saveNote(id: string, current: Current, value: ProjectNote, planId: ReturnType<typeof planIdOf>, create: boolean) {
    const note = input.withLinks(value, { planId });
    const context = { ...current, notes: create ? [note, ...current.notes] : replace(current.notes, note) };
    await checkLinks(id, current, current.notes, [note]);
    await save(id, context);
    return { note, context };
  }
  const createNote: Runtime['createNote'] = async (id, value) => {
    const body = bodyOf(value);
    const planId = planIdOf(value);
    return lock(id, async () => {
      const now = Date.now();
      const current = await load(id);
      if (current.notes.length >= C.PROJECT_NOTE_MAX_ITEMS) throw invalid(`A project can hold at most ${C.PROJECT_NOTE_MAX_ITEMS} notes`);
      const origin = input.noteOriginInput.parse(value.origin);
      return saveNote(id, current, { id: createId(), body, createdAt: now, updatedAt: now,
        source: C.isNoteSource(value.source) ? value.source : 'manual', pinned: false, ...(origin && { origin }) }, planId, true);
    });
  };
  const updateNote: Runtime['updateNote'] = async (id, key, patch, options = {}) => {
    const target = required(key, 'noteId');
    const planId = planIdOf(patch);
    const pinned = patch?.pinned;
    if (!isString(patch?.body) && !isBoolean(pinned) && planId === undefined) throw new Error('body, pinned or planId is required');
    const body = isString(patch?.body) ? bodyOf(patch) : null;
    const expected = input.optionalTextInput.safeParse(options.expectedBody);
    if (!expected.success) throw invalid('expectedBody must be a string');
    return lock(id, async () => {
      const now = Date.now();
      const current = await load(id);
      const prior = current.notes.find(row => row.id === target);
      if (!prior) return null;
      if (expected.data !== undefined && expected.data !== prior.body) throw invalid('Project note changed; reload before saving', 409);
      return saveNote(id, current, { ...prior, ...(body && { body, updatedAt: now }), ...(isBoolean(pinned) && { pinned }) }, planId, false);
    });
  };
  const deleteNote: Runtime['deleteNote'] = async (id, key) => {
    const target = required(key, 'noteId');
    return lock(id, async () => {
      const current = await load(id);
      const notes = current.notes.filter(row => row.id !== target);
      if (notes.length === current.notes.length) return { deleted: false, context: current };
      const context = { ...current, notes };
      await save(id, context);
      return { deleted: true, context };
    });
  };
  const readPlan: Runtime['readPlan'] = async (id, key) => {
    const target = required(key, 'planId');
    const external = sharedFile(target);
    const link = external ? { file: external, shared: true, createdAt: 0 }
      : (await load(id)).plans.find(item => item.id === target);
    if (!link) return null;
    const dir = link.shared ? await shared(id) : plansDirFor(id);
    if (!dir) return null;
    const file = path.join(dir, link.file);
    const raw = await readPlanFile(fs, file);
    if (raw === null) return null;
    const { title, body } = input.parsePlanMarkdown(raw);
    return { id: target, file: link.file, path: file, createdAt: link.createdAt, title, body, raw, source: link.shared ? 'shared' : 'personal' };
  };
  const updatePlan: Runtime['updatePlan'] = async (id, key, value, options = {}) => {
    const target = required(key, 'planId');
    const raw = value?.raw;
    if (!isString(raw)) throw new Error('raw is required');
    const expected = input.optionalTextInput.safeParse(options.expectedRaw);
    if (!expected.success) throw invalid('expectedRaw must be a string');
    if (Buffer.byteLength(raw) > PLAN_FILE_MAX_BYTES) throw invalid('Plan markdown is too large');
    const write = async (file: string) => {
      const state = await writePlanFile(fs, file, raw, expected.data);
      if (state === 'changed') throw invalid('Plan changed; reload before saving', 409);
      return state !== null;
    };
    return lock(id, async () => {
      const file = sharedFile(target);
      if (file) {
        const dir = await shared(id);
        if (!dir || !await write(path.join(dir, file))) return null;
        changed(id);
        const { title, body } = input.parsePlanMarkdown(raw);
        const { context, plan } = await result(id, target);
        return { plan: plan ?? { id: target, file, title, createdAt: Date.now(), pinned: false, source: 'shared' as const },
          context, title, body, raw };
      }
      const current = await load(id);
      const link = current.plans.find(item => item.id === target);
      if (!link) return null;
      const dir = await folder(id, link);
      if (!dir || !await write(path.join(dir, link.file))) return null;
      const { title, body } = input.parsePlanMarkdown(raw);
      const next = { ...link, title, updatedAt: Math.max(Date.now(), (link.updatedAt ?? 0) + 1) };
      await save(id, { ...current, plans: replace(current.plans, next) });
      return { ...await committed(id, next), title, body, raw };
    });
  };
  const createPlan: Runtime['createPlan'] = async (id, value) => {
    const title = input.planTitleInput.parse(value?.title) || 'Plan';
    const body = isString(value?.body) ? value.body.slice(0, C.PROJECT_PLAN_BODY_MAX_LENGTH) : '';
    return lock(id, async () => {
      const current = await load(id);
      if (current.plans.length >= C.PROJECT_PLAN_MAX_ITEMS) throw invalid(`A project can hold at most ${C.PROJECT_PLAN_MAX_ITEMS} personal plans`);
      const createdAt = Date.now();
      const dir = plansDirFor(id);
      await fs.mkdir(dir, { recursive: true });
      const stem = `${createdAt}-${input.slugifyPlanTitle(title)}`;
      let file = `${stem}.md`;
      let index = 1;
      while (current.plans.some(plan => !plan.shared && plan.file === file)) file = `${stem}-${index++}.md`;
      await fs.writeFile(path.join(dir, file), input.formatPlanMarkdown(title, body), 'utf8');
      const link = { id: createId(), file, title, createdAt, pinned: false };
      await save(id, { ...current, plans: [link, ...current.plans] });
      return committed(id, link);
    });
  };
  const setPlanPinned: Runtime['setPlanPinned'] = async (id, key, pinned) => {
    const target = required(key, 'planId');
    return lock(id, async () => {
      const current = await load(id);
      const link = current.plans.find(plan => plan.id === target);
      if (!link) return null;
      const next = { ...link, pinned: pinned === true };
      await save(id, { ...current, plans: replace(current.plans, next) });
      return committed(id, next);
    });
  };
  const exists = (file: string) => fs.lstat(file).then(() => true, () => false);
  const deletePlan: Runtime['deletePlan'] = async (id, key) => {
    const target = required(key, 'planId');
    const finish = async (deleted: boolean) => ({ deleted, context: await readContext(id) });
    return lock(id, async () => {
      const file = sharedFile(target);
      if (file) {
        const dir = await shared(id);
        if (!dir || !await exists(path.join(dir, file))) return finish(false);
        const current = await load(id);
        await fs.rm(path.join(dir, file), { force: true });
        const next = input.withPlanUnlinked(current, target);
        if (next !== current || current.planSessions[target]) {
          await save(id, { ...next, planSessions: input.withoutKey(current.planSessions, target) });
        } else changed(id);
      } else {
        const current = await load(id);
        const link = current.plans.find(plan => plan.id === target);
        if (!link) return finish(false);
        const dir = await folder(id, link);
        const next = input.withPlanUnlinked(current, target);
        if (next !== current && await notesTodosFileFor(id)) await save(id, next);
        await save(id, { ...next, plans: current.plans.filter(item => item.id !== target),
          planSessions: input.withoutKey(current.planSessions, target) });
        if (dir) await fs.rm(path.join(dir, link.file), { force: true });
      }
      return finish(true);
    });
  };
  async function move(source: string, dir: string, wanted: string, taken = new Set<string>()) {
    await fs.mkdir(dir, { recursive: true });
    let file = wanted;
    let index = 1;
    const base = wanted.replace(/\.md$/, '');
    while (taken.has(file) || await exists(path.join(dir, file))) file = `${base}-${index++}.md`;
    const dest = path.join(dir, file);
    try { await fs.rename(source, dest); }
    catch (error) {
      if (!C.hasErrorCode(error) || error.code !== 'EXDEV') throw error;
      await fs.copyFile(source, dest, constants.COPYFILE_EXCL);
      await fs.rm(source, { force: true });
    }
    return file;
  }
  const sharePlan: Runtime['sharePlan'] = async (id, key) => {
    const target = required(key, 'planId');
    return lock(id, async () => {
      const dir = await shared(id);
      if (!dir) throw new Error('shared plans folder is required');
      const current = await load(id);
      const link = current.plans.find(plan => plan.id === target);
      if (!link || link.shared) return null;
      const source = path.join(plansDirFor(id), link.file);
      if (!await fs.access(source).then(() => true, () => false)) return null;
      const file = await move(source, dir, link.file);
      await save(id, { ...current, plans: replace(current.plans, { ...link, file, shared: true }) });
      const context = await readContext(id);
      return { plan: context.plans.find(plan => plan.id === target), context };
    });
  };
  const unsharePlan: Runtime['unsharePlan'] = async (id, key) => {
    const target = required(key, 'planId');
    return lock(id, async () => {
      const dir = await shared(id);
      if (!dir) return null;
      const current = await load(id);
      const own = current.plans.find(plan => plan.id === target && plan.shared);
      const name = own ? own.file : sharedFile(target);
      if (!name) return null;
      const source = path.join(dir, name);
      const raw = await readPlanFile(fs, source);
      if (raw === null) return null;
      const taken = new Set(current.plans.filter(plan => !plan.shared).map(plan => plan.file));
      const file = await move(source, plansDirFor(id), name, taken);
      const title = input.parsePlanMarkdown(raw).title;
      const link = { ...own ?? { id: createId(), createdAt: Date.now(), pinned: false }, file, title, shared: false };
      const session = current.planSessions[target];
      const relink = <T extends PlanLinks>(row: T) => !own && row.planId === target ? { ...row, planId: link.id } : row;
      await save(id, { ...current, notes: current.notes.map(relink), todos: current.todos.map(relink),
        plans: own ? replace(current.plans, link) : [link, ...current.plans],
        planSessions: !own && session ? { ...input.withoutKey(current.planSessions, target), [link.id]: session } : current.planSessions });
      return committed(id, link);
    });
  };
  const setPlanSession: Runtime['setPlanSession'] = async (id, key, value) => {
    const target = required(key, 'planId');
    const sessionId = asNonEmptyString(value?.sessionId);
    if (!sessionId && value?.sessionId !== null) throw invalid('sessionId is required');
    return lock(id, async () => {
      const current = await load(id);
      if (!await planExists(id, current, target)) return null;
      if (sessionId || current.planSessions[target]) {
        const planSessions = sessionId ? { ...current.planSessions, [target]: { sessionId, linkedAt: Date.now() } }
          : input.withoutKey(current.planSessions, target);
        await save(id, { ...current, planSessions });
      }
      return result(id, target);
    });
  };
  const { subscribe, adoptProjectContext, switchNotesTodosStorage, withContextLock, readLocalContext, writePersonalContext } = store;
  const imports = createContextImports({ fsPromises: fs, readLocalContext, writePersonalContext, notesTodosFileFor,
    plansDirFor, withWriteLock: lock, withContextLock, assertTodoGraph, planExists });
  return {
    ...imports, projectsDirPath, subscribe, readContext, adoptProjectContext, switchNotesTodosStorage, setPlanSession,
    saveTodos, createTodo, updateTodo, deleteTodo, createNote, updateNote, deleteNote,
    readPlan, updatePlan, createPlan, setPlanPinned, deletePlan, sharePlan, unsharePlan, contextPathFor, plansDirFor,
  };
};
