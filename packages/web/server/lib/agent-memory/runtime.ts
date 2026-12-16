const MEMORY_VERSION = 1;

export const MEMORY_TITLE_MAX_LENGTH = 60;
export const MEMORY_BODY_MAX_LENGTH = 2000;

const GLOBAL_MEMORY_MAX_ITEMS = 60;
const PROJECT_MEMORY_MAX_ITEMS = 200;

import { asNonEmptyString } from '../shared/guards.js';
import { projectConfigFileStemOf } from '../projects/project-id.js';
import { findThreatPattern } from './threat-patterns.js';
import { resolveWriteTarget, withJsonTargets, writeJsonAtomic } from '../shared/atomic-json.js';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { isMemoryRecord, isMemoryText, isMemoryTimestamp, isMemoryType } from './contracts.js';
import type { MemoryDocument, MemoryEntry, MemoryRecord, MemoryScope, MemoryTarget, MemoryWriteInput } from './contracts.js';

interface MemoryRuntimeDependencies {
  fsPromises: Pick<typeof import('node:fs/promises'), 'readFile' | 'mkdir' | 'writeFile' | 'rename' | 'rm' | 'realpath' | 'lstat' | 'readlink' | 'chmod' | 'stat'>;
  path: Pick<typeof import('node:path'), 'join' | 'dirname'>;
  projectsDirPath: string;
  userConfigRoot: string;
  createId?: () => string;
  storageIdOf?: (projectId: string) => string;
}

interface ResolvedMemoryTarget {
  scope: MemoryScope;
  key: string;
  filePath: string;
}

const count = z.number().int().nonnegative().catch(0);

const dreamRecordSchema = z.object({
  finishedAt: z.number().nonnegative(),
  status: z.enum(['done', 'failed']).catch('done'),
  merged: count,
  removed: count,
  rewritten: count,
  undone: z.boolean().catch(false),
  error: z.string().min(1).transform((value) => value.slice(0, 500)).nullable().catch(null),
  toDocs: z.array(z.string().min(1)).max(200).catch([]),
});

const dreamStateSchema = z.object({
  memoryFile: z.string().optional(),
  lastRunAt: z.number().nonnegative().nullable().catch(null),
  record: dreamRecordSchema.nullable().catch(null),
  snapshot: z.array(z.unknown()).nullable().catch(null),
  after: z.array(z.object({ id: z.string().min(1), updatedAt: z.number() })).nullable().catch(null),
});

export type DreamRecord = z.infer<typeof dreamRecordSchema>;
export type DreamState = Omit<z.infer<typeof dreamStateSchema>, 'snapshot'> & { snapshot: MemoryEntry[] | null };

interface DreamWriteInput {
  lastRunAt: number | null;
  record: unknown;
  snapshot: unknown;
  after?: unknown;
}

interface StoredDreamState {
  lastRunAt: number | null;
  record: DreamRecord | null;
  snapshot: unknown[] | null;
  after: unknown[] | null;
}

interface DreamBinding {
  memoryFile: string;
  stateFile: string;
  stateTarget: string;
}

interface DreamMutation {
  before: MemoryEntry;
  after: MemoryEntry | null;
}

interface DreamPassStore {
  target: MemoryTarget;
  binding: DreamBinding;
  mutations: Map<string, DreamMutation>;
}

interface DreamPass {
  stores: Map<string, DreamPassStore>;
  closed: boolean;
  conflict: boolean;
}

interface MemoryMutationContext {
  origin?: 'user';
  sessionId?: string;
}

const isMemoryOrContextDocument = (value: MemoryRecord) => 'entries' in value || 'notes' in value
  || 'todos' in value || 'plans' in value || 'planSessions' in value;

const PROJECT_ID_PATTERN = /^[a-zA-Z0-9._:-]+$/;

const DUPLICATE_OVERLAP_THRESHOLD = 0.75;

const DUPLICATE_MIN_TOKENS = 4;

const RELATED_OVERLAP_THRESHOLD = 0.4;
const RELATED_LIMIT = 3;

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'from', 'has',
  'have', 'in', 'into', 'is', 'it', 'its', 'not', 'of', 'on', 'or', 'that',
  'the', 'their', 'them', 'they', 'this', 'to', 'was', 'were', 'when', 'with',
]);

const tokenize = (value: string) => {
  const tokens = new Set<string>();
  for (const raw of String(value).toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || STOP_WORDS.has(raw)) continue;
    tokens.add(raw);
  }
  return tokens;
};

const overlapFraction = (incoming: Set<string>, existing: Set<string>) => {
  if (incoming.size === 0) return 0;
  let shared = 0;
  for (const token of incoming) {
    if (existing.has(token)) shared += 1;
  }
  return shared / incoming.size;
};

const findSupersededEntry = (entries: MemoryEntry[], title: string, body: string) => {
  const lowerTitle = title.toLowerCase();
  const exact = entries.find((entry) => entry.title.toLowerCase() === lowerTitle);
  if (exact) return exact;

  const incoming = tokenize(`${title} ${body}`);
  if (incoming.size < DUPLICATE_MIN_TOKENS) return null;

  let best: MemoryEntry | null = null;
  let bestScore = 0;
  for (const entry of entries) {
    const score = overlapFraction(incoming, tokenize(`${entry.title} ${entry.body}`));
    if (score >= DUPLICATE_OVERLAP_THRESHOLD && score > bestScore) {
      best = entry;
      bestScore = score;
    }
  }
  return best;
};

const findRelatedEntries = (entries: MemoryEntry[], title: string, body: string) => {
  const incoming = tokenize(`${title} ${body}`);
  if (incoming.size < DUPLICATE_MIN_TOKENS) return [];
  return entries
    .map((entry) => ({ entry, score: overlapFraction(incoming, tokenize(`${entry.title} ${entry.body}`)) }))
    .filter(({ score }) => score >= RELATED_OVERLAP_THRESHOLD)
    .sort((left, right) => right.score - left.score)
    .slice(0, RELATED_LIMIT)
    .map(({ entry }) => entry);
};

const clampLength = (value: string, maxLength: number) => {
  return value.length > maxLength ? value.slice(0, maxLength) : value;
};

const limitForScope = (scope: MemoryScope) => (scope === 'global' ? GLOBAL_MEMORY_MAX_ITEMS : PROJECT_MEMORY_MAX_ITEMS);

const sanitizeEntries = (value: unknown[], now: number, scope: MemoryScope) => {
  const result: MemoryEntry[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (result.length >= limitForScope(scope)) break;
    if (!isMemoryRecord(entry)) continue;

    const id = asNonEmptyString(entry.id);
    const title = clampLength(asNonEmptyString(entry.title) || '', MEMORY_TITLE_MAX_LENGTH);
    const body = clampLength(isMemoryText(entry.body) ? entry.body : '', MEMORY_BODY_MAX_LENGTH).trim();
    if (!id || !title || !body || seen.has(id)) continue;
    seen.add(id);

    const createdAt = isMemoryTimestamp(entry.createdAt) && entry.createdAt >= 0 ? entry.createdAt : now;
    const sessionId = asNonEmptyString(entry.sessionId);
    const sanitized: MemoryEntry = {
      id,
      title,
      body,
      type: isMemoryType(entry.type) ? entry.type : 'fact',
      createdAt,
      updatedAt: isMemoryTimestamp(entry.updatedAt) && entry.updatedAt >= 0 ? entry.updatedAt : createdAt,
    };
    if (findThreatPattern(`${title}\n${body}`)) sanitized.flagged = true;
    if (sessionId) sanitized.sessionId = sessionId;
    result.push(sanitized);
  }

  return result.sort((a, b) => b.updatedAt - a.updatedAt);
};

const createEmptyMemory = (): MemoryDocument => ({ version: MEMORY_VERSION, entries: [] });

const hasRandomUuid = (value: Crypto | undefined): value is Crypto => (
  value !== undefined && typeof value.randomUUID === 'function'
);

export const createAgentMemoryRuntime = (deps: MemoryRuntimeDependencies) => {
  const { fsPromises, path, projectsDirPath, userConfigRoot, createId, storageIdOf = (projectId: string) => projectId } = deps;

  const idFactory = createId
    ? createId
    : () => (hasRandomUuid(globalThis.crypto)
      ? crypto.randomUUID()
      : `mem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

  const writeLocks = new Map<string, Promise<void>>();
  const listeners = new Set<(hint?: { origin: 'user' }) => void>();
  const subscribe = (listener: (hint?: { origin: 'user' }) => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };

  const sanitizeProjectId = (projectId: string | undefined) => {
    const value = asNonEmptyString(projectId);
    if (!value) {
      throw new Error('projectId is required');
    }
    if (!PROJECT_ID_PATTERN.test(value)) {
      throw new Error('projectId contains unsupported characters');
    }
    return value;
  };

  const projectTargetOf = (storageKey: string): ResolvedMemoryTarget => ({
    scope: 'project',
    key: `project:${storageKey}`,
    filePath: path.join(projectsDirPath, projectConfigFileStemOf(storageKey), 'memory.json'),
  });

  const resolveTarget = (target: MemoryTarget): ResolvedMemoryTarget => {
    if (target?.scope === 'global') {
      return { scope: 'global', key: 'global', filePath: path.join(userConfigRoot, 'memory.json') };
    }
    if (target?.scope === 'project') {
      return projectTargetOf(sanitizeProjectId(storageIdOf(sanitizeProjectId(target.projectId))));
    }
    throw new Error('scope is required');
  };

  const readJson = async (filePath: string) => {
    let raw;
    try {
      raw = await fsPromises.readFile(filePath, 'utf8');
    } catch (error) {
      if (isMemoryRecord(error) && error.code === 'ENOENT') return { missing: true, value: null };
      throw error;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return { missing: false, value: isMemoryRecord(parsed) ? parsed : null };
    } catch {
      return { missing: false, value: null };
    }
  };

  const withWriteLock = async <T>(key: string, mutate: () => Promise<T>): Promise<T> => {
    const previous = writeLocks.get(key) || Promise.resolve();
    let release = () => {};
    const next = new Promise<void>((resolve) => { release = resolve; });
    const chained = previous.finally(() => next);
    writeLocks.set(key, chained);

    await previous;
    try {
      return await mutate();
    } finally {
      release();
      if (writeLocks.get(key) === chained) {
        writeLocks.delete(key);
      }
    }
  };

  const withMemoryWrite = <T>(resolved: ResolvedMemoryTarget, mutate: () => Promise<T>) =>
    withWriteLock(resolved.key, () => withJsonTargets(fsPromises, [resolved.filePath], mutate));

  const readResolved = async (resolved: ResolvedMemoryTarget, strict = false, forWrite = false): Promise<MemoryDocument> => {
    const stored = await readJson(resolved.filePath);

    if (!stored.missing) {
      if (!stored.value || !Array.isArray(stored.value.entries)) {
        throw new Error('Stored agent memory is malformed');
      }
      const now = strict ? 0 : Date.now();
      if (forWrite && resolved.scope === 'global' && stored.value.entries.length > GLOBAL_MEMORY_MAX_ITEMS
          && sanitizeEntries(stored.value.entries, now, 'project').length > GLOBAL_MEMORY_MAX_ITEMS) {
        throw new Error('The memory file exceeds the global limit; saving would remove entries');
      }
      const entries = sanitizeEntries(stored.value.entries, now, resolved.scope);
      if (strict && entries.length !== stored.value.entries.length) throw new Error('Stored agent memory has incomplete entries');
      return { version: MEMORY_VERSION, entries };
    }
    return createEmptyMemory();
  };
  const read = async (target: MemoryTarget) => readResolved(resolveTarget(target));
  const readSyncEntries = async (target: MemoryTarget) => readResolved(resolveTarget(target), true);

  const write = async (resolved: ResolvedMemoryTarget, entries: MemoryEntry[], context?: MemoryMutationContext, beforeCommit?: () => Promise<void>, onCommitted?: () => void) => {
    await writeJsonAtomic(fsPromises, resolved.filePath, JSON.stringify({ version: MEMORY_VERSION, entries }, null, 2),
      beforeCommit ? 'pinned' : 'follow', undefined, beforeCommit);
    onCommitted?.();
    for (const listener of listeners) listener(context?.origin ? { origin: context.origin } : undefined);
  };

  const importEntry = (target: MemoryTarget, id: string, value: MemoryEntry | null, matches: (entry: MemoryEntry | null) => boolean, targetStillMatches: () => boolean) => {
    const resolved = resolveTarget(target);
    return withMemoryWrite(resolved, async () => {
      if (!targetStillMatches()) return 'unavailable';
      const current = await readResolved(resolved, true);
      const existing = current.entries.find((entry) => entry.id === id) ?? null;
      if (!matches(existing)) return 'changed';
      const entries = current.entries.filter((entry) => entry.id !== id);
      if (value) {
        const [entry] = sanitizeEntries([value], Date.now(), resolved.scope);
        if (!entry || entry.id !== id || entries.length >= limitForScope(resolved.scope)) return 'invalid';
        entries.push(entry);
      }
      if (existing || value) await write(resolved, entries);
      return 'applied';
    });
  };

  const create = async (target: MemoryTarget, value: MemoryWriteInput) => {
    const resolved = resolveTarget(target);
    const title = clampLength(asNonEmptyString(value?.title) || '', MEMORY_TITLE_MAX_LENGTH);
    if ((asNonEmptyString(value?.body)?.length ?? 0) > MEMORY_BODY_MAX_LENGTH && isMemoryText(value.body)) {
      throw new Error(`body holds at most ${MEMORY_BODY_MAX_LENGTH} characters, and this one is ${value.body.trim().length}`);
    }
    const body = clampLength(isMemoryText(value?.body) ? value.body : '', MEMORY_BODY_MAX_LENGTH).trim();
    if (!title) throw new Error('title is required');
    if (!body) throw new Error('body is required');

    return withMemoryWrite(resolved, async () => {
      const now = Date.now();
      const current = await readResolved(resolved, false, true);

      const existing = findSupersededEntry(current.entries, title, body);
      if (existing) {
        const updated = {
          ...existing,
          title,
          body,
          updatedAt: now,
        };
        if (isMemoryType(value?.type)) updated.type = value.type;
        const entries = current.entries.map((entry) => (entry.id === existing.id ? updated : entry));
        await write(resolved, entries);
        return { entry: updated, entries, replaced: true };
      }

      const limit = limitForScope(resolved.scope);
      if (current.entries.length >= limit) {
        const titles = current.entries.map((entry) => `- ${entry.title}`).join('\n');
        throw new Error(
          `${resolved.scope} memory is full (${current.entries.length}/${limit} entries). `
          + 'Consolidate before saving anything else: merge overlapping entries by rewriting one '
          + 'with its memoryId, and delete what is stale or wrong. Then retry this save, '
          + `all in this turn. Current entries:\n${titles}`,
        );
      }

      const sessionId = asNonEmptyString(value?.sessionId);
      const entry: MemoryEntry = {
        id: idFactory(),
        title,
        body,
        type: isMemoryType(value?.type) ? value.type : 'fact',
        createdAt: now,
        updatedAt: now,
      };
      if (findThreatPattern(`${title}\n${body}`)) entry.flagged = true;
      if (sessionId) entry.sessionId = sessionId;
      const related = findRelatedEntries(current.entries, title, body);
      const entries = [entry, ...current.entries];
      await write(resolved, entries);
      return { entry, entries, replaced: false, related };
    });
  };

  const update = async (target: MemoryTarget, memoryId: string | undefined, patch: MemoryWriteInput, context?: MemoryMutationContext) => {
    const id = asNonEmptyString(memoryId);
    if (!id) throw new Error('memoryId is required');

    const patchTitle = patch?.title;
    const patchBody = patch?.body;
    const patchType = patch?.type;
    const hasTitle = isMemoryText(patchTitle);
    const hasBody = isMemoryText(patchBody);
    const hasType = isMemoryType(patchType);
    if (!hasTitle && !hasBody && !hasType) {
      throw new Error('title, body or type is required');
    }
    const title = hasTitle ? clampLength(patchTitle, MEMORY_TITLE_MAX_LENGTH).trim() : null;
    if (hasBody && (asNonEmptyString(patchBody)?.length ?? 0) > MEMORY_BODY_MAX_LENGTH) {
      throw new Error(`body holds at most ${MEMORY_BODY_MAX_LENGTH} characters, and this one is ${patchBody.trim().length}`);
    }
    const body = hasBody ? clampLength(patchBody, MEMORY_BODY_MAX_LENGTH).trim() : null;
    if (hasTitle && !title) throw new Error('title is required');
    if (hasBody && !body) throw new Error('body is required');

    return mutateMemory(target, context, async (resolved, save) => {
      const current = await readResolved(resolved, false, true);
      const existing = current.entries.find((entry) => entry.id === id);
      if (!existing) {
        return null;
      }

      const updated = {
        ...existing,
        updatedAt: Math.max(Date.now(), existing.updatedAt + (context?.sessionId && dreamPasses.get(context.sessionId) ? 1 : 0)),
      };
      if (title !== null) updated.title = title;
      if (body !== null) updated.body = body;
      if (hasType) updated.type = patchType;
      delete updated.flagged;
      if (findThreatPattern(`${updated.title}\n${updated.body}`)) updated.flagged = true;
      const entries = current.entries.map((entry) => (entry.id === id ? updated : entry));
      await save(entries, existing, updated);
      return { entry: updated, entries };
    });
  };

  const remove = async (target: MemoryTarget, memoryId: string | undefined, context?: MemoryMutationContext) => {
    const id = asNonEmptyString(memoryId);
    if (!id) throw new Error('memoryId is required');

    return mutateMemory(target, context, async (resolved, save) => {
      const current = await readResolved(resolved, false, true);
      const existing = current.entries.find((entry) => entry.id === id);
      if (!existing) {
        return { deleted: false, entries: current.entries };
      }
      const entries = current.entries.filter((entry) => entry.id !== id);
      await save(entries, existing, null);
      return { deleted: true, entries };
    });
  };

  const readAll = async (projectId: string | null) => {
    const settled = await Promise.allSettled([
      read({ scope: 'global' }),
      projectId ? read({ scope: 'project', projectId }) : Promise.resolve(createEmptyMemory()),
    ]);

    return {
      global: settled[0].status === 'fulfilled' ? settled[0].value.entries : [],
      project: settled[1].status === 'fulfilled' ? settled[1].value.entries : [],
      globalFailed: settled[0].status === 'rejected',
      projectFailed: settled[1].status === 'rejected',
    };
  };

  const dreamStatePath = (resolved: ResolvedMemoryTarget) => path.join(path.dirname(resolved.filePath), 'memory-dream.json');

  const resolveDreamBinding = async (resolved: ResolvedMemoryTarget): Promise<DreamBinding | null> => {
    const memoryFile = await resolveWriteTarget(fsPromises, resolved.filePath);
    let stateFile = dreamStatePath(resolved);
    const current = await readJson(stateFile);
    if (!current.missing) {
      const parsed = dreamStateSchema.safeParse(current.value);
      if (!parsed.success || !current.value || isMemoryOrContextDocument(current.value)) return null;
      const bound = parsed.data.memoryFile;
      if (bound !== memoryFile) {
        if ((await fsPromises.lstat(stateFile)).isSymbolicLink()) return null;
        if (bound) {
          const suffix = createHash('sha256').update(memoryFile).digest('hex');
          stateFile = path.join(path.dirname(stateFile), `memory-dream-${suffix}.json`);
          const separate = await readJson(stateFile);
          if (!separate.missing && (!separate.value || separate.value.memoryFile !== memoryFile
            || isMemoryOrContextDocument(separate.value)
            || !(await fsPromises.lstat(stateFile)).isFile())) return null;
        }
      }
    }
    const stateTarget = await resolveWriteTarget(fsPromises, stateFile);
    return stateTarget === memoryFile ? null : { memoryFile, stateFile, stateTarget };
  };

  const getDreamBinding = async (target: MemoryTarget) => resolveDreamBinding(resolveTarget(target)).catch(() => null);

  const bindingMatches = (current: DreamBinding | null, expected: DreamBinding) => current?.memoryFile === expected.memoryFile
    && current.stateTarget === expected.stateTarget && current.stateFile === expected.stateFile;
  const matchesDreamBinding = async (target: MemoryTarget, expected: DreamBinding) => bindingMatches(await getDreamBinding(target), expected);
  const dreamPasses = new Map<string, DreamPass | null>();
  const dreamConflict = () => Object.assign(new Error('Memory target changed or is outside the dreaming pass'), { status: 409 });

  const beginDreamPass = (sessionId: string, targets: { target: MemoryTarget; binding: DreamBinding }[]) => {
    dreamPasses.set(sessionId, {
      closed: false,
      conflict: false,
      stores: new Map(targets.map(({ target, binding }) => [resolveTarget(target).key, { target, binding, mutations: new Map() }])),
    });
  };

  const endDreamPass = async (sessionId: string) => {
    const pass = dreamPasses.get(sessionId);
    dreamPasses.set(sessionId, null);
    if (!pass) return null;
    pass.closed = true;
    await Promise.all([...pass.stores.keys()].map((key) => withWriteLock(key, async () => {})));
    return pass;
  };

  const assertDreamMayCreate = (sessionId?: string) => {
    if (!sessionId || !dreamPasses.has(sessionId)) return;
    const pass = dreamPasses.get(sessionId);
    if (pass) pass.conflict = true;
    throw dreamConflict();
  };

  const mutateMemory = <T>(target: MemoryTarget, context: MemoryMutationContext | undefined, mutate: (
    resolved: ResolvedMemoryTarget,
    save: (entries: MemoryEntry[], before: MemoryEntry, after: MemoryEntry | null) => Promise<void>,
  ) => Promise<T>) => {
    const resolved = resolveTarget(target);
    const sessionId = context?.sessionId;
    if (!sessionId || !dreamPasses.has(sessionId)) {
      return withMemoryWrite(resolved, () => mutate(resolved, (entries) => write(resolved, entries, context)));
    }
    const pass = dreamPasses.get(sessionId);
    if (!pass || pass.closed) throw dreamConflict();
    const store = pass.stores.get(resolved.key);
    if (!store) {
      pass.conflict = true;
      throw dreamConflict();
    }
    const pinned = { ...resolved, filePath: store.binding.memoryFile };
    const verify = async () => {
      const matches = await matchesDreamBinding(store.target, store.binding);
      if (!matches || pass.closed || pass.conflict) {
        pass.conflict = true;
        throw dreamConflict();
      }
    };
    return withMemoryWrite(pinned, async () => {
      await verify();
      return mutate(pinned, async (entries, before, after) => {
        await write(pinned, entries, context, verify, () => {
          store.mutations.set(before.id, { before: store.mutations.get(before.id)?.before ?? before, after });
        });
      });
    });
  };

  const readDreamState = async (target: MemoryTarget): Promise<DreamState> => {
    const resolved = resolveTarget(target);
    const empty = { lastRunAt: null, record: null, snapshot: null, after: null };
    try {
      const binding = await resolveDreamBinding(resolved);
      if (!binding) return empty;
      const file = binding.stateFile;
      const { value } = await readJson(file);
      const parsed = dreamStateSchema.safeParse(value);
      if (!parsed.success) return empty;
      const { memoryFile, lastRunAt, record, snapshot, after } = parsed.data;
      if (!memoryFile) {
        if ((await fsPromises.lstat(file)).isSymbolicLink()) return empty;
        return { ...empty, lastRunAt, record };
      }
      if (memoryFile !== binding.memoryFile) return empty;
      return { lastRunAt, record, snapshot: snapshot ? sanitizeEntries(snapshot, Date.now(), resolved.scope) : null, after };
    } catch {
      return empty;
    }
  };

  const writeDreamState = async (resolved: ResolvedMemoryTarget, state: StoredDreamState, binding: DreamBinding, detached = false) => {
    const { stateTarget: filePath, memoryFile } = binding;
    const { value, missing } = await readJson(filePath);
    if (value && isMemoryOrContextDocument(value)) {
      throw new Error('Dream state points to a memory or project context file');
    }
    if ((value?.memoryFile !== undefined && value.memoryFile !== memoryFile)
      || (detached && !missing && value?.memoryFile !== memoryFile)) {
      throw Object.assign(new Error('Dream state belongs to a different or unverified memory file'), { status: 409 });
    }
    const verify = async () => {
      if (await resolveWriteTarget(fsPromises, binding.stateFile) !== filePath
        || (!detached && !bindingMatches(await resolveDreamBinding(resolved), binding))) throw dreamConflict();
    };
    await verify();
    await writeJsonAtomic(fsPromises, filePath, JSON.stringify({ version: MEMORY_VERSION, memoryFile, ...state }, null, 2), 'pinned', undefined, verify);
  };

  const recordDream = async (target: MemoryTarget, { lastRunAt, record, snapshot, after = null }: DreamWriteInput, expected?: DreamBinding, detached = false) => {
    const resolved = resolveTarget(target);
    const binding = expected ?? await resolveDreamBinding(resolved);
    if (!binding) throw Object.assign(new Error('Dream state belongs to a different or unverified memory file'), { status: 409 });
    return withWriteLock(resolved.key, () => withJsonTargets(fsPromises, [binding.stateTarget], async () => {
      const state: StoredDreamState = {
        lastRunAt,
        record: dreamRecordSchema.nullable().catch(null).parse(record ?? null),
        snapshot: Array.isArray(snapshot) ? snapshot : null,
        after: Array.isArray(snapshot) && Array.isArray(after) ? after : null,
      };
      await writeDreamState(resolved, state, binding, detached);
      return state;
    }));
  };

  const undoDream = async (target: MemoryTarget, hint?: { origin: 'user' }) => {
    const resolved = resolveTarget(target);
    const binding = await getDreamBinding(target);
    if (!binding) return null;
    return withWriteLock(resolved.key, () => withJsonTargets(fsPromises, [binding.memoryFile, binding.stateTarget], async () => {
      if (!bindingMatches(await resolveDreamBinding(resolved), binding)) return null;
      const state = await readDreamState(target);
      if (!state.record || state.record.undone || !state.snapshot || !state.after) return null;
      const current = await readResolved(resolved, false, true);
      const leftByPass = new Map(state.after.map((item) => [item.id, item.updatedAt]));
      const beforeById = new Map(state.snapshot.map((entry) => [entry.id, entry]));
      const currentIds = new Set(current.entries.map((entry) => entry.id));
      const entries = current.entries.map((entry) => {
        const before = beforeById.get(entry.id);
        const passVersion = leftByPass.get(entry.id);
        const rewrittenByPass = before && passVersion !== undefined && passVersion !== before.updatedAt;
        return rewrittenByPass && entry.updatedAt === passVersion ? before : entry;
      });
      for (const before of state.snapshot) {
        if (!leftByPass.has(before.id) && !currentIds.has(before.id)) entries.push(before);
      }
      const restored = entries.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limitForScope(resolved.scope));
      if (!bindingMatches(await resolveDreamBinding(resolved), binding)) return null;
      await write({ ...resolved, filePath: binding.memoryFile }, restored, hint, async () => {
        if (!await matchesDreamBinding(target, binding)) throw dreamConflict();
      });
      const record = { ...state.record, undone: true };
      await writeDreamState(resolved, { lastRunAt: state.lastRunAt, record, snapshot: null, after: null }, binding);
      return { entries: restored, record };
    }));
  };

  const adoptProjectMemory = async (sourceKey: string, targetKey: string) => {
    const source = projectTargetOf(sanitizeProjectId(sourceKey));
    const target = projectTargetOf(sanitizeProjectId(targetKey));
    if (source.key === target.key) return;
    const sourceDreamPath = dreamStatePath(source);
    const targetDreamPath = dreamStatePath(target);
    const files = [source.filePath, target.filePath, sourceDreamPath, targetDreamPath];
    await withWriteLock(target.key, () => withWriteLock(source.key, () => withJsonTargets(fsPromises, files, async () => {
      const from = await readJson(source.filePath);
      if (!from.missing) {
        if (!from.value || !Array.isArray(from.value.entries)) throw new Error(`Stored agent memory ${source.filePath} is malformed`);
        const into = await readJson(target.filePath);
        if (!into.missing && (!into.value || !Array.isArray(into.value.entries))) throw new Error(`Stored agent memory ${target.filePath} is malformed`);
        const now = Date.now();
        const byId = new Map<string, MemoryEntry>();
        for (const entry of [...sanitizeEntries(from.value.entries, now, 'project'), ...sanitizeEntries(Array.isArray(into.value?.entries) ? into.value.entries : [], now, 'project')]) {
          const kept = byId.get(entry.id);
          if (!kept || entry.updatedAt >= kept.updatedAt) byId.set(entry.id, entry);
        }
        await write(target, [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt));
      }
      if (!(await readJson(targetDreamPath)).missing) return;
      const { value: sourceDream } = await readJson(sourceDreamPath);
      const parsed = dreamStateSchema.safeParse(sourceDream);
      if (!parsed.success) return;
      const { memoryFile, ...state } = parsed.data;
      const link = await fsPromises.lstat(sourceDreamPath);
      if (memoryFile ? memoryFile !== await resolveWriteTarget(fsPromises, source.filePath) : link.isSymbolicLink()) return;
      const stat = link.isSymbolicLink() ? await fsPromises.stat(sourceDreamPath) : link;
      const adoptedState = memoryFile ? state : { ...state, snapshot: null, after: null };
      await writeJsonAtomic(fsPromises, targetDreamPath, JSON.stringify({
        version: MEMORY_VERSION, ...adoptedState, memoryFile: await resolveWriteTarget(fsPromises, target.filePath),
      }, null, 2), 'follow', stat.mode & 0o7777);
      if (link.isFile()) await fsPromises.rm(sourceDreamPath);
    })));
  };

  return { read, readAll, create, update, remove, importEntry, readSyncEntries, subscribe, resolveTarget, readDreamState, getDreamBinding, matchesDreamBinding, beginDreamPass, endDreamPass, assertDreamMayCreate, recordDream, undoDream, adoptProjectMemory };
};

export type AgentMemoryRuntime = ReturnType<typeof createAgentMemoryRuntime>;
