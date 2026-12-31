import { AsyncLocalStorage } from 'node:async_hooks';
import { binding } from './native.js';
import { projectConfigFileStemOf } from './lib/projects/project-id.js';
import { withJsonTargets, writeJsonAtomic } from './lib/shared/atomic-json.js';
import { createKeyedSerializer } from './lib/shared/keyed-serializer.js';
import { asNonEmptyString, isRecord, isString } from './lib/shared/guards.js';
import { mayShareLocalContext } from './lib/project-context/context-aliases.js';
import { MALFORMED_NOTES_TODOS_FILE, PLAN_FILE_PATTERN, PROJECT_CONTEXT_VERSION as version,
  PROJECT_ID_PATTERN, PROJECT_NOTE_MAX_ITEMS, PROJECT_TODO_MAX_ITEMS, hasErrorCode, isTimestamp } from './lib/project-context/contracts.js';
import { notesInput, todosInput, parsePlanMarkdown, planLinksInput, planSessionsInput } from './lib/project-context/stored-inputs.js';
import type { NotesTodos, ProjectContextDependencies, StoredContext, StoredContextInput, StorageSwitch } from '../contracts/lib/project-context/contracts.js';

type Hint = { origin: 'user' };
const origin = new AsyncLocalStorage<Hint>();
export const withProjectContextUserOrigin = (run: () => void) => origin.run({ origin: 'user' }, run);
const union = binding<<T extends { id: string }>(into: T[], from: T[], merge: boolean) => T[]>('spaces.contextUnion');
export const invalid = (message: string, status = 400) => Object.assign(new Error(message), { status });
export const missingFile = <T>(error: T) => hasErrorCode(error) && error.code === 'ENOENT';
const equal = <A, B>(a: A, b: B) => JSON.stringify(a) === JSON.stringify(b);
function clean(id: string) {
  const key = asNonEmptyString(id);
  if (!key) throw new Error('projectId is required');
  if (!PROJECT_ID_PATTERN.test(key)) throw new Error('projectId contains unsupported characters');
  return key;
}
function lists(input: StoredContextInput, now: number) {
  return { notes: notesInput.parse([input.notes, now]), todos: todosInput.parse([input.todos, now]) };
}
function plans(input: StoredContextInput, now: number) {
  return { plans: planLinksInput.parse([input.plans, now]), planSessions: planSessionsInput.parse(input.planSessions) };
}
export function contextStore({
  fsPromises: fs, path, projectsDirPath: root, storageIdOf = id => id, isStorageShared = () => false,
  resolveNotesTodosFile = async () => null, onChanged,
}: ProjectContextDependencies) {
  const serial = createKeyedSerializer();
  const pinned = new AsyncLocalStorage<{ project: string; storage: string }>();
  const files = new Map<string, string | null>();
  const changes = new Map<string, number>();
  const listeners = new Set<(hint?: Hint) => void>();
  const prefix = Math.random().toString(36).slice(2, 10);
  const changed = (id: string) => onChanged?.(clean(id));
  function notify(id: string) {
    changed(id);
    for (const listener of listeners) listener(origin.getStore());
  }
  function storage(id: string) {
    const project = clean(id);
    const held = pinned.getStore();
    return held?.project === project ? held.storage : clean(storageIdOf(project));
  }
  const dir = (key: string) => path.join(root, projectConfigFileStemOf(key));
  const location = (key: string) => path.join(dir(key), 'context.json');
  const contextPathFor = (id: string) => location(storage(id));
  const plansDirFor = (id: string) => path.join(dir(storage(id)), 'plans');
  const notesTodosFileFor = async (id: string) => files.has(clean(id)) ? files.get(clean(id)) : resolveNotesTodosFile(clean(id));
  function withContextLock<T>(id: string, work: () => Promise<T>) {
    const key = storage(id);
    return serial(key, () => withJsonTargets(fs, [location(key)], () => pinned.run({ project: clean(id), storage: key }, work)));
  }
  function withWriteLock<T>(id: string, work: () => Promise<T>) {
    const key = clean(id);
    return withContextLock(key, async () => {
      try {
        files.set(key, await resolveNotesTodosFile(key));
        return await work();
      } finally { files.delete(key); }
    });
  }
  const write = (file: string, value: StoredContextInput, links: 'follow' | 'replace' = 'follow') =>
    writeJsonAtomic(fs, file, JSON.stringify(value, null, 2), links);
  async function text(file: string) {
    try { return await fs.readFile(file, 'utf8'); }
    catch (error) { if (missingFile(error)) return; throw error; }
  }
  async function read(file: string, context = false): Promise<StoredContextInput | null | undefined> {
    const raw = await text(file);
    if (raw === undefined) return;
    let value: StoredContextInput;
    try { value = JSON.parse(raw); } catch { return null; }
    if (!isRecord(value)) return null;
    if (context && ('entries' in value || 'lastRunAt' in value)) throw invalid('Project context points to an agent memory file', 409);
    return value;
  }
  async function repository(file: string, now: number): Promise<NotesTodos> {
    const doc = await read(file);
    if (doc === undefined) return { notes: [], todos: [] };
    if (!doc || [doc.notes, doc.todos].some(value => value !== undefined && !Array.isArray(value))) {
      throw Object.assign(new Error(`Notes and todos file ${file} is malformed`), { code: MALFORMED_NOTES_TODOS_FILE });
    }
    return lists(doc, now);
  }
  function migrate(id: string, now: number) {
    const file = path.join(root, `${projectConfigFileStemOf(clean(id))}.json`);
    return withJsonTargets(fs, [file], async () => {
      const doc = await read(file);
      if (!doc || [doc.projectNotes, doc.projectTodos, doc.projectPlanFiles].every(value => value === undefined)) return;
      const folder = plansDirFor(id);
      const links = [];
      for (const entry of Array.isArray(doc.projectPlanFiles) ? doc.projectPlanFiles : []) {
        if (!isRecord(entry)) continue;
        const key = asNonEmptyString(entry.id);
        const source = asNonEmptyString(entry.path);
        if (!key || !source) continue;
        const name = path.basename(source);
        if (!PLAN_FILE_PATTERN.test(name)) continue;
        const dest = path.join(folder, name);
        let raw = await text(dest);
        if (raw === undefined) {
          raw = await text(source);
          if (raw === undefined) continue;
          await fs.mkdir(folder, { recursive: true });
          await fs.writeFile(dest, raw, 'utf8');
        }
        links.push({ id: key, file: name, title: parsePlanMarkdown(raw).title, createdAt: isTimestamp(entry.createdAt) ? entry.createdAt : now });
      }
      const converted = { version, ...lists({ notes: doc.projectNotes, todos: doc.projectTodos }, now), plans: planLinksInput.parse([links, now]) };
      await write(contextPathFor(id), converted);
      delete doc.projectNotes;
      delete doc.projectTodos;
      delete doc.projectPlanFiles;
      await write(file, doc);
      return converted;
    });
  }
  async function local(id: string, strict = false): Promise<StoredContext> {
    const now = Date.now();
    const saved = await read(contextPathFor(id), true);
    if (saved === null) throw new Error('Stored project context is malformed');
    if (saved === undefined && pinned.getStore()?.project !== clean(id)) return withContextLock(id, () => local(id, strict));
    const doc: StoredContextInput = saved ?? await migrate(id, now) ?? {};
    const time = strict && saved ? 0 : now;
    const result = { version, ...lists(doc, time), ...plans(doc, time) };
    if (strict && saved) {
      for (const key of ['notes', 'todos', 'plans'] as const) {
        const raw = saved[key];
        if (raw === undefined || (key === 'notes' && isString(raw))) continue;
        if (!Array.isArray(raw) || raw.length !== result[key].length) throw new Error('Stored project context has incomplete lists');
      }
    }
    return result;
  }
  async function load(id: string) {
    const current = await local(id);
    const file = await notesTodosFileFor(id);
    const notesTodosStore = `${file ? 'repository' : 'local'}:${prefix}.${changes.get(clean(id)) ?? 0}`;
    return { ...current, ...(file && await repository(file, Date.now())), notesTodosStore };
  }
  async function save(id: string, { notes, todos, plans: links, planSessions = {} }: StoredContext) {
    const file = await notesTodosFileFor(id);
    const target = contextPathFor(id);
    if (file) {
      const now = Date.now();
      const kept = await read(target, true) ?? {};
      if (!equal(plans(kept, now), { plans: links, planSessions })) {
        await write(target, { version, notes: kept.notes ?? [], todos: kept.todos ?? [], plans: links, planSessions });
      }
      if (!equal(await repository(file, now), { notes, todos })) await write(file, { version: 1, notes, todos }, 'replace');
    } else await write(target, { version, notes, todos, plans: links, planSessions });
    notify(id);
  }
  const switchNotesTodosStorage = async (id: string, { enabled, file, commit }: StorageSwitch) => withWriteLock(id, async () => {
    const key = clean(id);
    if (enabled && !file) throw new Error('project checkout not found');
    if (Boolean(files.get(key)) === enabled) return commit();
    const now = Date.now();
    const current = await local(id);
    const empty: NotesTodos = { notes: [], todos: [] };
    const remote = !file ? empty : await repository(file, now).catch(error => {
      if (!enabled && hasErrorCode(error) && error.code === MALFORMED_NOTES_TODOS_FILE) return empty;
      throw error;
    });
    const [into, from] = enabled ? [remote, current] : [current, remote];
    const merged = { notes: union(into.notes, from.notes, true), todos: union(into.todos, from.todos, true) };
    if (merged.notes.length > PROJECT_NOTE_MAX_ITEMS || merged.todos.length > PROJECT_TODO_MAX_ITEMS) {
      throw invalid(`Together they exceed ${PROJECT_NOTE_MAX_ITEMS} notes or ${PROJECT_TODO_MAX_ITEMS} todos`);
    }
    const target = contextPathFor(id);
    const saveLocal = (entries: NotesTodos) => write(target, { version, ...entries, plans: current.plans, planSessions: current.planSessions });
    if (!enabled) await saveLocal(merged);
    else if (file && !equal(remote, merged)) await write(file, { version: 1, ...merged }, 'replace');
    await commit();
    changes.set(key, (changes.get(key) ?? 0) + 1);
    try {
      if (enabled && (current.notes.length || current.todos.length) && !isStorageShared(key) && !await mayShareLocalContext(fs, root, target)) {
        await saveLocal(empty);
      }
    } finally { notify(key); }
  });
  async function adoptProjectContext(sourceId: string, targetId: string, id: string) {
    const source = clean(sourceId);
    const target = clean(targetId);
    if (source === target) return;
    const src = location(source);
    const dest = location(target);
    await serial(target, () => serial(source, () => withJsonTargets(fs, [src, dest], async () => {
      const kept = await read(dest, true);
      if (kept === null) throw new Error(`Stored project context ${dest} is malformed`);
      if (await read(src, true) === undefined) await pinned.run({ project: clean(id), storage: source }, () => migrate(id, Date.now()));
      const fromDir = path.join(dir(source), 'plans');
      const toDir = path.join(dir(target), 'plans');
      const entries = await fs.readdir(fromDir).catch(error => { if (missingFile(error)) return []; throw error; });
      if (entries.length) await fs.mkdir(toDir, { recursive: true });
      for (const entry of entries) {
        const to = path.join(toDir, entry);
        try { await fs.access(to); } catch { await fs.rename(path.join(fromDir, entry), to); }
      }
      const raw = await read(src, true);
      if (raw === undefined) return;
      if (raw === null) throw new Error(`Stored project context ${src} is malformed`);
      const now = Date.now();
      const into = { ...lists(kept ?? {}, now), ...plans(kept ?? {}, now) };
      const from = { ...lists(raw, now), ...plans(raw, now) };
      await write(dest, { ...raw, ...kept, version, notes: union(into.notes, from.notes, false),
        todos: union(into.todos, from.todos, false), plans: union(into.plans, from.plans, false),
        planSessions: { ...from.planSessions, ...into.planSessions } });
    })));
  }
  return {
    withContextLock, withWriteLock, notesTodosFileFor, contextPathFor, plansDirFor, load, save, changed,
    switchNotesTodosStorage, adoptProjectContext, readLocalContext: (id: string) => local(id, true),
    subscribe(listener: (hint?: Hint) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async writePersonalContext(id: string, value: StoredContext) { await write(contextPathFor(id), value); notify(id); },
  };
}
