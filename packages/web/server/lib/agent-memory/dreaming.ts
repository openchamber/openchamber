import { z } from 'zod';

import { readChatsDefaults } from '../scheduled-tasks/chats-scope.js';
import { asNonEmptyString } from '../shared/guards.js';
import { isMemoryRecord as isRecord } from './contracts.js';
import type { MemoryChangedEvent, MemoryEntry, MemoryScope, MemoryTarget } from './contracts.js';
import type { AgentMemoryRuntime, DreamState } from './runtime.js';
import type { MemoryIndexMeasurement } from '../session-knowledge/contracts.js';
import type { createHiddenSessionRegistry } from '../opencode/hidden-sessions.js';
import type { createChatsScope } from '../scheduled-tasks/chats-scope.js';
import type { NamespaceSyncState, SyncStatusSnapshot } from '../account-sync/status.js';

interface DreamProject {
  id?: unknown;
  path?: unknown;
  defaultModel?: unknown;
  defaultAgent?: unknown;
  defaultVariant?: unknown;
}

interface DreamSettings {
  projects?: unknown;
  activeProjectId?: unknown;
  agentMemoryDreamingModel?: unknown;
  agentMemoryDreamingVariant?: unknown;
  agentMemoryToolEnabled?: unknown;
  agentMemoryDreamingEnabled?: unknown;
  defaultModel?: unknown;
  defaultAgent?: unknown;
  defaultVariant?: unknown;
  chatsDefaultModel?: unknown;
  chatsDefaultAgent?: unknown;
  chatsDefaultVariant?: unknown;
}

interface DreamModel {
  providerID: string;
  id: string;
  variant?: string;
}

interface DreamCandidate {
  project: DreamProject;
  directory: string;
  projectId: string;
  entries: MemoryEntry[] | null;
  state: DreamState;
}

interface DreamPass extends DreamCandidate {
  entries: MemoryEntry[];
  includeProject: boolean;
  includeGlobal: boolean;
  global: MemoryEntry[];
}

interface DreamPassTarget {
  key: MemoryScope;
  target: MemoryTarget;
}

interface DreamDependencies {
  agentMemoryRuntime: AgentMemoryRuntime;
  readSettings: () => Promise<DreamSettings | null>;
  resolveProjectId: (directory: string) => Promise<string>;
  measureIndex: (entries: { global: MemoryEntry[]; project: MemoryEntry[] }) => MemoryIndexMeasurement;
  hiddenSessions: Pick<ReturnType<typeof createHiddenSessionRegistry>, 'has' | 'add'>;
  chatsScope?: Pick<ReturnType<typeof createChatsScope>, 'id' | 'root'> | null;
  buildOpenCodeUrl: (pathname: string, directory: string) => string | URL;
  getOpenCodeAuthHeaders: () => DreamRequestHeaders;
  emitMemoryChanged?: (event: MemoryChangedEvent) => void;
  isDirectoryTrusted?: (directory: string) => boolean | Promise<boolean>;
  resolveSessionDefaults: (input: { settings: DreamSettings | null; project: DreamProject }) => {
    providerID: string | null;
    modelID: string | null;
    variant?: string | null;
  };
  isAutoModel?: (model: { providerID: string; modelID: string }) => boolean;
  memorySyncReady?: () => boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
  passTimeoutMs?: number;
  pollIntervalMs?: number;
  requestTimeoutMs?: number;
  log?: (message: string) => void;
}

export interface DreamSessionRequest {
  agent?: string;
  title: string;
  location: { directory: string };
  metadata: { hidden: boolean; openchamber: { kind: string; expires?: number } };
  permissions: typeof DREAM_PERMISSIONS;
  model?: DreamModel;
}

interface DreamRequestOptions {
  directory?: string;
  body?: DreamSessionRequest | { text: string };
  signal?: AbortSignal;
}

interface DreamRequestHeaders {
  [name: string]: string;
}

const DREAM_SESSION_KIND = 'memory-dream';

const START_DELAY_MS = 5 * 60 * 1000;
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const FOLLOW_UP_DELAY_MS = 60 * 1000;
const DUE_AFTER_MS = 24 * 60 * 60 * 1000;
const MIN_CHANGED_ENTRIES = 10;
const PASS_TIMEOUT_MS = 30 * 60 * 1000;
const RETRY_AFTER_FAILURE_MS = 6 * 60 * 60 * 1000;
const POLL_INTERVAL_MS = 5000;
const START_GRACE_MS = 30 * 1000;
const REQUEST_TIMEOUT_MS = 60 * 1000;
const LEFTOVER_PAGES = 10;

export const dreamRequest = ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl = fetch, requestTimeoutMs = REQUEST_TIMEOUT_MS }:
  Pick<DreamDependencies, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'fetchImpl' | 'requestTimeoutMs'>) =>
  async (method: string, pathname: string, { directory, body, signal }: DreamRequestOptions = {}) => {
    const timeout = AbortSignal.timeout(requestTimeoutMs);
    const headers: DreamRequestHeaders = { ...getOpenCodeAuthHeaders() };
    if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
    const init: RequestInit = { method, headers, signal: signal ? AbortSignal.any([signal, timeout]) : timeout };
    if (body) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const response = await fetchImpl(buildOpenCodeUrl(pathname, ''), init);
    if (!response.ok) throw Object.assign(new Error(`${method} ${pathname} answered ${response.status}`), { statusCode: response.status });
    const text = await response.text();
    const answer: unknown = text ? JSON.parse(text) : null;
    return answer;
  };

const DREAM_PERMISSIONS = [
  { action: '*', resource: '*', effect: 'deny' },
  { action: 'provider.use', resource: '*', effect: 'allow' },
  { action: 'read', resource: '*', effect: 'allow' },
  { action: 'read', resource: '*.env', effect: 'deny' },
  { action: 'read', resource: '*.env.*', effect: 'deny' },
  { action: 'glob', resource: '*', effect: 'allow' },
  { action: 'grep', resource: '*', effect: 'allow' },
  { action: 'skill', resource: '*', effect: 'allow' },
  { action: 'execute', resource: '*', effect: 'allow' },
  { action: 'openchamber_*', resource: '*', effect: 'allow' },
  { action: 'shell', resource: 'git log*', effect: 'allow' },
  { action: 'shell', resource: 'git show*', effect: 'allow' },
]

const splitModel = (value: string | null): DreamModel | null => {
  const text = asNonEmptyString(value);
  const slash = text ? text.indexOf('/') : -1;
  if (!text || slash <= 0 || slash === text.length - 1) return null;
  return { providerID: text.slice(0, slash), id: text.slice(slash + 1) };
};

const describeEntries = (entries: MemoryEntry[]) => entries.map((entry) => JSON.stringify({
  memoryId: entry.id,
  type: entry.type,
  title: entry.title,
  body: entry.body,
  updated: new Date(entry.updatedAt).toISOString().slice(0, 10),
  flagged: entry.flagged === true,
})).join('\n');

export const buildDreamPrompt = ({ directory, global, project, index }: {
  directory: string;
  global: MemoryEntry[] | null | undefined;
  project: MemoryEntry[] | null | undefined;
  index: MemoryIndexMeasurement;
}) => {
  const sections = [];
  if (project) sections.push(`## Project memory (scope "project", project at ${directory})\n\n${describeEntries(project) || '(empty)'}`);
  if (global) sections.push(`## The user's memory (scope "global")\n\n${describeEntries(global) || '(empty)'}`);
  const fit = index.omitted > 0
    ? `Sessions get every title in ${index.budget} characters, and ${index.omitted} titles do not fit now. Merge related entries into topical ones until every title fits: the one that stays gets a title naming the topic and a body keeping every detail that is still true. Never delete what is still true just to fit.`
    : `Sessions get every title in ${index.budget} characters, and all of them fit now. Keep entries that only touch the same topic apart: each title naming one thing is what tells a session which entry to read.`;
  return [
    'Tidy the agent memory below. This runs in the background: nobody reads this session, so never ask anything, and act only through the openchamber_memory tool. Do not save new entries: memory.save with a memoryId rewrites an entry, memory.delete removes one.',
    '',
    'Decide by evidence, whoever wrote an entry:',
    '- Project entries: check the files, commands, flags and decisions they name against the project (code, AGENTS.md, skills, module docs, git log). Delete an entry the project\'s code or agent docs already state, one about work that is finished, a one-off task state, or one a newer entry or the project contradicts. A thing gone from the code is a hint, not proof: a decision can outlive renamed code.',
    '- The user\'s entries cannot be checked against code: only merge duplicates and drop what a newer entry contradicts.',
    '- An entry nothing contradicts and nothing else holds stays, as it is.',
    '- Merge entries that say the same thing or overlap: rewrite the one that stays, by its memoryId (title at most 60 characters, no date; body at most 2000 characters, keeping every detail that is still true), then delete the others.',
    '- Rewrite an entry whose details went out of date with what is true now.',
    '- Leave flagged entries alone.',
    `- ${fit}`,
    ...(project ? [
      '- Note the project entries that belong in the project\'s agent docs instead: a rule, a recipe, a gotcha or a decision about this codebase that every agent and teammate working here should know, when the project keeps agent instructions (AGENTS.md, skills, module docs) and they do not hold it yet. Not people, business, private setups or how the user likes to work: those stay in memory. Leave these entries as they are; the user moves them.',
    ] : []),
    '',
    'End your reply with one line and nothing after it: DREAM {"project": P, "global": G, "toDocs": [ids]}, where P and G are how many entries of that scope you deleted because you folded them into another, and toDocs lists the memoryIds of the project entries that belong in the agent docs.',
    '',
    ...sections,
  ].join('\n');
};

const messageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('assistant'),
    finish: z.string().optional().catch(undefined),
    error: z.object({ message: z.string() }).optional().catch(undefined),
    content: z.array(z.object({ type: z.string(), text: z.string().optional().catch(undefined) })).catch([]),
  }),
  z.object({
    type: z.literal('idle'),
    outcome: z.string().optional().catch(undefined),
    error: z.object({ message: z.string() }).optional().catch(undefined),
  }),
]);
export const messagesSchema = z.object({ data: z.array(z.unknown()) }).transform(({ data }) => data
  .map((message) => messageSchema.safeParse(message))
  .filter((parsed) => parsed.success)
  .map((parsed) => parsed.data));
export const createdSessionSchema = z.union([
  z.object({ data: z.object({ id: z.string().min(1) }) }).transform(({ data }) => data.id),
  z.object({ id: z.string().min(1) }).transform(({ id }) => id),
]);

const mergedCountSchema = z.number().int().nonnegative().catch(0);
const mergedReportSchema = z.object({
  project: mergedCountSchema,
  global: mergedCountSchema,
  toDocs: z.array(z.string().min(1)).catch([]),
});

const readMergedCount = (messages: z.infer<typeof messagesSchema>): z.infer<typeof mergedReportSchema> => {
  for (const message of messages) {
    if (message.type !== 'assistant') continue;
    for (const part of message.content) {
      const match = part.type === 'text' && part.text ? /DREAM\s*(\{.*\})/.exec(part.text) : null;
      if (!match || match[1] === undefined) continue;
      try {
        const report = mergedReportSchema.safeParse(JSON.parse(match[1]));
        if (report.success) return report.data;
      } catch {
        continue;
      }
    }
  }
  return { project: 0, global: 0, toDocs: [] };
};

export const readTurnFailure = (messages: z.infer<typeof messagesSchema>) => {
  const newestIdle = messages.find((message) => message.type === 'idle');
  if (newestIdle?.outcome === 'failed') return newestIdle.error?.message || 'The model run failed';
  const lastAnswer = messages.find((message) => message.type === 'assistant');
  if (!lastAnswer) return 'The model never answered';
  if (lastAnswer.finish === 'error') return lastAnswer.error?.message || 'The model run failed';
  return null;
};

export const diffDream = (before: MemoryEntry[], after: MemoryEntry[]) => {
  const afterById = new Map(after.map((entry) => [entry.id, entry]));
  let deleted = 0;
  let rewritten = 0;
  for (const entry of before) {
    const now = afterById.get(entry.id);
    if (!now) deleted += 1;
    else if (now.title !== entry.title || now.body !== entry.body || now.type !== entry.type) rewritten += 1;
  }
  return { deleted, rewritten };
};

const inactiveSyncStates = new Set<NamespaceSyncState>(['disabled', 'blocked-by-policy', 'retired']);
export const isMemorySyncReconciled = (status: SyncStatusSnapshot | null) => {
  const memory = status?.namespaces.memory;
  return !memory || inactiveSyncStates.has(memory.state) || memory.lastSyncedAt !== null;
};

export const createMemoryDreaming = (deps: DreamDependencies) => {
  const {
    agentMemoryRuntime,
    readSettings,
    resolveProjectId,
    measureIndex,
    hiddenSessions,
    chatsScope = null,
    buildOpenCodeUrl,
    getOpenCodeAuthHeaders,
    emitMemoryChanged = () => {},
    isDirectoryTrusted = () => true,
    resolveSessionDefaults,
    isAutoModel = () => false,
    memorySyncReady = () => true,
    fetchImpl = fetch,
    now = () => Date.now(),
    setTimer = (callback, ms) => setTimeout(callback, ms),
    clearTimer = (handle) => clearTimeout(handle),
    passTimeoutMs = PASS_TIMEOUT_MS,
    pollIntervalMs = POLL_INTERVAL_MS,
    requestTimeoutMs = REQUEST_TIMEOUT_MS,
    log = (message) => console.log(`[memory-dreaming] ${message}`),
  } = deps;

  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let stopped = true;
  let leftoversRemoved = false;

  const request = dreamRequest({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, requestTimeoutMs });

  const activeSessionIds = async () => {
    const answer = await request('GET', '/api/session/active');
    const data = isRecord(answer) && isRecord(answer.data) ? answer.data : isRecord(answer) ? answer : {};
    return Object.keys(data).filter((id) => !hiddenSessions.has(id));
  };

  const removeLeftovers = async () => {
    if (leftoversRemoved) return;
    let cursor: string | null = null;
    let complete = true;
    for (let page = 0; page < LEFTOVER_PAGES; page += 1) {
      const answer = await request('GET', `/api/session?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      const sessions: unknown[] = isRecord(answer) && Array.isArray(answer.data) ? answer.data : Array.isArray(answer) ? answer : [];
      for (const session of sessions) {
        if (!isRecord(session) || !isRecord(session.metadata) || !isRecord(session.metadata.openchamber)
          || session.metadata.openchamber.kind !== DREAM_SESSION_KIND || hiddenSessions.has(session.id)) continue;
      hiddenSessions.add(session.id);
        await agentMemoryRuntime.endDreamPass(String(session.id));
        await request('DELETE', `/api/session/${encodeURIComponent(String(session.id))}`).catch(() => { complete = false; });
      }
      cursor = asNonEmptyString(isRecord(answer) && isRecord(answer.cursor) ? answer.cursor.next : undefined);
      if (!cursor) break;
    }
    leftoversRemoved = complete;
  };

  const changedSince = (entries: MemoryEntry[], lastRunAt: number | null) => entries.filter((entry) => entry.updatedAt > (lastRunAt ?? 0)).length;

  const scopeIsDue = (state: DreamState, entries: MemoryEntry[], overflows: boolean) => {
    if (entries.length === 0) return false;
    const wait = state.record?.status === 'failed' ? RETRY_AFTER_FAILURE_MS : DUE_AFTER_MS;
    if (state.lastRunAt !== null && now() - state.lastRunAt < wait) return false;
    return overflows || changedSince(entries, state.lastRunAt) >= MIN_CHANGED_ENTRIES;
  };

  const readScopeEntries = async (target: MemoryTarget, label: string) => {
    try {
      return (await agentMemoryRuntime.read(target)).entries;
    } catch (caught) {
      log(`skipped ${label}: ${caught instanceof Error ? caught.message : String(caught)}`);
      return null;
    }
  };

  const findDuePass = async (settings: DreamSettings | null): Promise<DreamPass | null> => {
    const configured: unknown[] = Array.isArray(settings?.projects) ? settings.projects : [];
    const chats = chatsScope && !configured.some((project) => isRecord(project) && project.id === chatsScope.id)
      ? { id: chatsScope.id, path: chatsScope.root }
      : null;
    const projects = chats ? [...configured, chats] : configured;
    const [globalEntries, globalState] = await Promise.all([
      readScopeEntries({ scope: 'global' }, 'global memory'),
      agentMemoryRuntime.readDreamState({ scope: 'global' }),
    ]);
    const global = globalEntries ?? [];
    const candidates: DreamCandidate[] = [];
    for (const project of projects) {
      if (!isRecord(project)) continue;
      const directory = asNonEmptyString(project?.path);
      if (!directory || !(await isDirectoryTrusted(directory))) continue;
      const projectId = await resolveProjectId(directory).catch(() => '');
      if (!projectId) continue;
      const [entries, state] = await Promise.all([
        readScopeEntries({ scope: 'project', projectId }, `project memory of ${directory}`),
        agentMemoryRuntime.readDreamState({ scope: 'project', projectId }),
      ]);
      candidates.push({ project, directory, projectId, entries, state });
    }
    candidates.sort((left, right) => (left.state.lastRunAt ?? 0) - (right.state.lastRunAt ?? 0));

    const globalOverflows = measureIndex({ global, project: [] }).omitted > 0;
    const globalDue = globalEntries !== null && scopeIsDue(globalState, global, globalOverflows)
      && Boolean(await agentMemoryRuntime.getDreamBinding({ scope: 'global' }));
    for (const candidate of candidates) {
      if (candidate.entries === null) continue;
      const overflows = measureIndex({ global, project: candidate.entries }).omitted > 0;
      if (scopeIsDue(candidate.state, candidate.entries, overflows)
        && await agentMemoryRuntime.getDreamBinding({ scope: 'project', projectId: candidate.projectId })) {
        return { ...candidate, entries: candidate.entries, includeProject: true, includeGlobal: globalDue, global };
      }
    }
    if (globalDue && candidates.length > 0) {
      const active = candidates.find((candidate) => candidate.project?.id === settings?.activeProjectId)
        ?? candidates.findLast((candidate) => candidate.project !== chats)
        ?? candidates[candidates.length - 1];
      if (!active) return null;
      return { ...active, entries: active.entries ?? [], includeProject: false, includeGlobal: true, global };
    }
    return null;
  };

  const resolveModel = (settings: DreamSettings | null, project: DreamProject) => {
    const chosen = splitModel(asNonEmptyString(settings?.agentMemoryDreamingModel));
    if (chosen) {
      const variant = asNonEmptyString(settings?.agentMemoryDreamingVariant);
      if (variant) chosen.variant = variant;
      return chosen;
    }
    const defaults = resolveSessionDefaults({
      settings,
      project: chatsScope && project.id === chatsScope.id ? readChatsDefaults(settings) : project,
    });
    if (!defaults.providerID || !defaults.modelID) return null;
    if (isAutoModel({ providerID: defaults.providerID, modelID: defaults.modelID })) return null;
    const model: DreamModel = { providerID: defaults.providerID, id: defaults.modelID };
    if (defaults.variant) model.variant = defaults.variant;
    return model;
  };

  const runPass = async (settings: DreamSettings | null, pass: DreamPass) => {
    const { directory, projectId, includeProject, includeGlobal } = pass;
    const targets: DreamPassTarget[] = [
      ...(includeProject ? [{ key: 'project', target: { scope: 'project', projectId } }] satisfies DreamPassTarget[] : []),
      ...(includeGlobal ? [{ key: 'global', target: { scope: 'global' } }] satisfies DreamPassTarget[] : []),
    ];
    const snapshots = await Promise.all(targets.map(async (item) => {
      const binding = await agentMemoryRuntime.getDreamBinding(item.target);
      if (!binding) return null;
      return { ...item, binding, entries: (await agentMemoryRuntime.read(item.target)).entries };
    }));
    const ready = snapshots.filter((item) => item !== null);
    const unchanged = async () => (await Promise.all(ready.map(({ target, binding }) =>
      agentMemoryRuntime.matchesDreamBinding(target, binding)))).every(Boolean);
    if (ready.length !== targets.length || !await unchanged()) return;
    const before = Object.fromEntries(ready.map(({ key, entries }) => [key, entries]));

    let sessionID: string | null = null;
    let mutations: Awaited<ReturnType<AgentMemoryRuntime['endDreamPass']>> = null;
    const model = resolveModel(settings, pass.project);
    let error: string | null = null;
    let merged: z.infer<typeof mergedReportSchema> = { project: 0, global: 0, toDocs: [] };
    const controller = new AbortController();
    const timeout = setTimer(() => controller.abort(), passTimeoutMs);
    try {
      const session: DreamSessionRequest = {
        title: 'Memory dreaming',
        location: { directory },
        metadata: { hidden: true, openchamber: { kind: DREAM_SESSION_KIND } },
        permissions: DREAM_PERMISSIONS,
      };
      if (model) session.model = model;
      const created = createdSessionSchema.safeParse(await request('POST', '/api/session', { directory, body: session }));
      if (!created.success) throw new Error('OpenCode did not say which session it created');
      sessionID = created.data;
      hiddenSessions.add(sessionID);
      if (!await unchanged()) return;
      agentMemoryRuntime.beginDreamPass(sessionID, ready);
      await request('POST', `/api/session/${sessionID}/prompt`, {
        directory,
        body: {
          text: buildDreamPrompt({
            directory,
            project: includeProject ? before.project : null,
            global: includeGlobal ? before.global : null,
            index: measureIndex({ global: before.global ?? pass.global, project: before.project ?? pass.entries }),
          }),
        },
      });
      const promptedAt = now();
      let seenRunning = false;
      for (;;) {
        await new Promise<void>((resolve) => setTimer(resolve, pollIntervalMs));
        if (controller.signal.aborted) throw new Error('aborted');
        const active = await request('GET', '/api/session/active', { signal: controller.signal });
        const data = isRecord(active) && isRecord(active.data) ? active.data : isRecord(active) ? active : {};
        if (data[sessionID]) seenRunning = true;
        else if (seenRunning || now() - promptedAt > START_GRACE_MS) break;
      }
      const answer = messagesSchema.safeParse(await request('GET', `/api/session/${sessionID}/message`, { directory }));
      if (!answer.success) throw new Error('Could not read how the pass ended');
      const messages = answer.data;
      const failure = readTurnFailure(messages);
      if (failure) throw new Error(failure);
      merged = readMergedCount(messages);
    } catch (caught) {
      error = controller.signal.aborted ? 'The pass did not finish in time' : (caught instanceof Error ? caught.message : String(caught));
      if (sessionID) await request('POST', `/api/session/${sessionID}/interrupt`, { directory }).catch(() => {});
    } finally {
      clearTimer(timeout);
      if (sessionID) {
        mutations = await agentMemoryRuntime.endDreamPass(sessionID);
        await request('DELETE', `/api/session/${sessionID}`).catch(() => {
          leftoversRemoved = false;
        });
      }
    }

    const outcomes = await Promise.all(ready.map(async (item) => ({
      ...item, detached: !await agentMemoryRuntime.matchesDreamBinding(item.target, item.binding),
    })));
    if (mutations?.conflict || outcomes.some(({ detached }) => detached)) error = 'Memory target changed or is outside the dreaming pass';
    const finishedAt = now();
    for (const { key, target, binding, entries, detached } of outcomes) {
      const changes = mutations?.stores.get(agentMemoryRuntime.resolveTarget(target).key)?.mutations;
      if (detached && !changes?.size) continue;
      const original = new Map(entries.map((entry) => [entry.id, entry]));
      for (const [id, change] of changes ?? []) original.set(id, change.before);
      const previous = [...original.values()];
      const after = previous.flatMap((entry) => {
        const change = changes?.get(entry.id);
        return change ? change.after ?? [] : entry;
      });
      const { deleted, rewritten } = diffDream(previous, after);
      const mergedHere = error ? 0 : Math.min(merged[key], deleted);
      const changed = deleted + rewritten > 0;
      await agentMemoryRuntime.recordDream(target, {
        lastRunAt: finishedAt,
        record: {
          finishedAt,
          status: error ? 'failed' : 'done',
          merged: mergedHere,
          removed: deleted - mergedHere,
          rewritten,
          error,
          toDocs: !error && key === 'project' ? merged.toDocs.filter((id) => after.some((entry) => entry.id === id)) : [],
        },
        snapshot: changed ? previous : null,
        after: changed ? after.map((entry) => ({ id: entry.id, updatedAt: entry.updatedAt })) : null,
      }, binding, detached);
      emitMemoryChanged(key === 'project' ? { scope: 'project', projectId } : { scope: 'global' });
    }
    log(error ? `pass in ${directory} failed: ${error}` : `pass in ${directory} done`);
    return { error };
  };

  const schedule = (ms: number) => {
    if (stopped) return;
    if (timer) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      void check();
    }, ms);
    timer?.unref?.();
  };

  const check = async (): Promise<void> => {
    if (running) return running;
    running = (async () => {
      let next = CHECK_INTERVAL_MS;
      try {
        await removeLeftovers().catch(() => {});
        const settings = await readSettings();
        if (settings?.agentMemoryToolEnabled !== true || settings?.agentMemoryDreamingEnabled !== true) return;
        if ((await activeSessionIds()).length > 0) return;
        if (!memorySyncReady()) return;
        const pass = await findDuePass(settings);
        if (!pass) return;
        await runPass(settings, pass);
        next = FOLLOW_UP_DELAY_MS;
      } catch (caught) {
        log(`check failed: ${caught instanceof Error ? caught.message : String(caught)}`);
      } finally {
        running = null;
        schedule(next);
      }
    })();
    return running;
  };

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      schedule(START_DELAY_MS);
    },
    stop() {
      stopped = true;
      if (timer) clearTimer(timer);
      timer = null;
    },
    check,
  };
};
