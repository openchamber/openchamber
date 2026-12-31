import { z } from 'zod';
import { binding } from '../../native.js';
import { readChatsDefaults } from '../scheduled-tasks/chats-scope.js';
import { asNonEmptyString } from '../shared/guards.js';
import { isMemoryRecord } from './contracts.js';
import type { MemoryEntry, MemoryScope, MemoryTarget } from './contracts.js';
import type { AgentMemoryRuntime, DreamState } from './runtime.js';
import type * as API from '../../../contracts/lib/agent-memory/dreaming.js';
export type * from '../../../contracts/lib/agent-memory/dreaming.js';

type Deps = Parameters<typeof API.createMemoryDreaming>[0];
type Settings = Awaited<ReturnType<Deps['readSettings']>>;
type Project = Parameters<Deps['resolveSessionDefaults']>[0]['project'];
type Session = API.DreamSessionRequest;
type Pass = Awaited<ReturnType<AgentMemoryRuntime['endDreamPass']>>;
type Store = NonNullable<ReturnType<NonNullable<Pass>['stores']['get']>>;
type Report = { project: number; global: number; toDocs: string[] };
type Candidate = { project: Project; directory: string; projectId: string; entries: MemoryEntry[] | null; state: DreamState };
type Work = { candidate: Candidate; targets: MemoryTarget[]; global: MemoryEntry[] };
const due = binding<(state: DreamState, entries: MemoryEntry[], omitted: number, now: number) => boolean>('core.dreamDue');
const choose = binding<(items: Candidate[], active: Project['id'], chats: Project | null) => Candidate | null>('core.dreamProject');
const modelOf = binding<(settings: Settings, defaults: () => ReturnType<Deps['resolveSessionDefaults']>,
  auto: Deps['isAutoModel']) => Session['model'] | null>('core.dreamModel');
const outcome = binding<(entries: MemoryEntry[], changes: Store['mutations'] | undefined, scope: MemoryScope,
  error: string | null, merged: Report, time: number) => Parameters<AgentMemoryRuntime['recordDream']>[1]>('core.dreamOutcome');
export const buildDreamPrompt = binding<typeof API.buildDreamPrompt>('core.dreamPrompt');
export const diffDream = binding<typeof API.diffDream>('core.dreamDiff');
export const readTurnFailure = binding<typeof API.readTurnFailure>('core.dreamFailure');
export const isMemorySyncReconciled = binding<typeof API.isMemorySyncReconciled>('core.dreamReady');

const text = z.string().optional().catch(undefined);
const failure = z.object({ message: z.string() }).optional().catch(undefined);
const message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('assistant'), finish: text, error: failure,
    content: z.array(z.object({ type: z.string(), text })).catch([]) }),
  z.object({ type: z.literal('idle'), outcome: text, error: failure }),
]);
export const messagesSchema: typeof API.messagesSchema = z.object({ data: z.array(z.unknown()) }).transform(({ data }) =>
  data.flatMap(value => message.safeParse(value).data ?? []));
const session = z.object({ id: z.string().min(1) });
export const createdSessionSchema: typeof API.createdSessionSchema = z.union([
  z.object({ data: session }).transform(result => result.data.id), session.transform(row => row.id),
]);
const count = z.number().int().nonnegative().catch(0);
const report = z.object({ project: count, global: count, toDocs: z.array(z.string().min(1)).catch([]) });
function readReport(rows: z.output<typeof messagesSchema>): Report {
  for (const row of rows) {
    if (row.type !== 'assistant') continue;
    for (const part of row.content) {
      if (part.type !== 'text' || !part.text) continue;
      const json = /DREAM\s*(\{.*\})/.exec(part.text)?.[1];
      if (!json) continue;
      try {
        const parsed = report.safeParse(JSON.parse(json));
        if (parsed.success) return parsed.data;
      } catch { continue; }
    }
  }
  return { project: 0, global: 0, toDocs: [] };
}
const permissions: Session['permissions'] = [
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
];
export const dreamRequest: typeof API.dreamRequest = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl = fetch, requestTimeoutMs = 60000,
}) => async (method, pathname, { directory, body, signal } = {}) => {
  const timeout = AbortSignal.timeout(requestTimeoutMs);
  const headers = { ...getOpenCodeAuthHeaders() };
  if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
  const init: RequestInit = { method, headers, signal: signal ? AbortSignal.any([signal, timeout]) : timeout };
  if (body) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const response = await fetchImpl(buildOpenCodeUrl(pathname, ''), init);
  if (!response.ok) throw Object.assign(new Error(`${method} ${pathname} answered ${response.status}`), { statusCode: response.status });
  const raw = await response.text();
  return raw ? JSON.parse(raw) : null;
};
const globalTarget: MemoryTarget = { scope: 'global' };
const sessions = '/api/session';
const kind = 'memory-dream';
const failureMessage = z.unknown().transform(error => error instanceof Error ? error.message : String(error));
export const createMemoryDreaming: typeof API.createMemoryDreaming = deps => {
  const {
    agentMemoryRuntime: memory, hiddenSessions: hidden, measureIndex, chatsScope: chats, now = () => Date.now(),
    setTimer = (callback, ms) => setTimeout(callback, ms), clearTimer = handle => clearTimeout(handle),
    log = message => console.log(`[memory-dreaming] ${message}`),
  } = deps;
  const request = dreamRequest(deps);
  let stopped = true;
  let cleaned = false;
  let timer: NodeJS.Timeout | null = null;
  let running: Promise<void> | null = null;
  async function active(signal?: AbortSignal) {
    const answer = await request('GET', `${sessions}/active`, signal ? { signal } : undefined);
    if (!isMemoryRecord(answer)) return {};
    return isMemoryRecord(answer.data) ? answer.data : answer;
  }
  async function cleanup() {
    let cursor: string | null = null;
    let success = true;
    for (let page = 0; page < 10; page++) {
      const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
      const response = await request('GET', `${sessions}?limit=200${query}`);
      const envelope = isMemoryRecord(response) ? response : null;
      const rows = Array.isArray(envelope?.data) ? envelope.data : Array.isArray(response) ? response : [];
      for (const row of rows) {
        if (!isMemoryRecord(row) || !isMemoryRecord(row.metadata) || !isMemoryRecord(row.metadata.openchamber)
          || row.metadata.openchamber.kind !== kind || hidden.has(row.id)) continue;
        hidden.add(row.id);
        const id = String(row.id);
        await memory.endDreamPass(id);
        await request('DELETE', `${sessions}/${encodeURIComponent(id)}`).catch(() => { success = false; });
      }
      cursor = isMemoryRecord(envelope?.cursor) ? asNonEmptyString(envelope.cursor.next) : null;
      if (!cursor) break;
    }
    cleaned = success;
  }
  async function read(target: MemoryTarget, label: string) {
    return Promise.all([
      memory.read(target).then(data => data.entries).catch(error => {
        log(`skipped ${label}: ${failureMessage.parse(error)}`);
        return null;
      }),
      memory.readDreamState(target),
    ]);
  }
  async function find(settings: NonNullable<Settings>): Promise<Work | null> {
    const projects: unknown[] = Array.isArray(settings.projects) ? [...settings.projects] : [];
    const extra = chats && !projects.some(item => isMemoryRecord(item) && item.id === chats.id) ? { id: chats.id, path: chats.root } : null;
    if (extra) projects.push(extra);
    const [rows, state] = await read(globalTarget, 'global memory');
    const global = rows ?? [];
    const candidates: Candidate[] = [];
    for (const project of projects) {
      if (!isMemoryRecord(project)) continue;
      const directory = asNonEmptyString(project.path);
      if (!directory || (deps.isDirectoryTrusted && !await deps.isDirectoryTrusted(directory))) continue;
      const projectId = await deps.resolveProjectId(directory).catch(() => '');
      if (!projectId) continue;
      const [entries, saved] = await read({ scope: 'project', projectId }, `project memory of ${directory}`);
      candidates.push({ project, directory, projectId, entries, state: saved });
    }
    candidates.sort((a, b) => (a.state.lastRunAt ?? 0) - (b.state.lastRunAt ?? 0));
    const targets: MemoryTarget[] = [];
    const omitted = measureIndex({ global, project: [] }).omitted;
    if (rows && due(state, global, omitted, now()) && await memory.getDreamBinding(globalTarget)) targets.push(globalTarget);
    for (const candidate of candidates) {
      const project = candidate.entries;
      if (!project || !due(candidate.state, project, measureIndex({ global, project }).omitted, now())) continue;
      const target: MemoryTarget = { scope: 'project', projectId: candidate.projectId };
      if (await memory.getDreamBinding(target)) return { candidate, global, targets: [target, ...targets] };
    }
    const candidate = targets.length && choose(candidates, settings.activeProjectId, extra);
    return candidate ? { candidate, global, targets } : null;
  }
  async function wait(id: string, directory: string, signal: AbortSignal) {
    const start = now();
    let seen = false;
    for (;;) {
      await new Promise<void>(resolve => setTimer(resolve, deps.pollIntervalMs ?? 5000));
      signal.throwIfAborted();
      if ((await active(signal))[id]) seen = true;
      else if (seen || now() - start > 30000) break;
    }
    const answer = messagesSchema.safeParse(await request('GET', `${sessions}/${id}/message`, { directory }));
    if (!answer.success) throw new Error('Could not read how the pass ended');
    const reason = readTurnFailure(answer.data);
    if (reason) throw new Error(reason);
    return readReport(answer.data);
  }
  async function run(settings: Settings, { candidate, global, targets }: Work) {
    const { directory, projectId, project } = candidate;
    const ready = (await Promise.all(targets.map(async target => {
      const binding = await memory.getDreamBinding(target);
      if (!binding) return null;
      return { key: target.scope, target, binding, entries: (await memory.read(target)).entries };
    }))).filter(item => item !== null);
    const unchanged = async () => (await Promise.all(ready.map(item => memory.matchesDreamBinding(item.target, item.binding)))).every(Boolean);
    if (ready.length !== targets.length || !await unchanged()) return;
    const snapshot = Object.fromEntries(ready.map(item => [item.key, item.entries]));
    const model = modelOf(settings, () => deps.resolveSessionDefaults({
      settings, project: chats && project.id === chats.id ? readChatsDefaults(settings) : project,
    }), deps.isAutoModel);
    const controller = new AbortController();
    const timeout = setTimer(() => controller.abort(), deps.passTimeoutMs ?? 1800000);
    let id: string | undefined;
    let changes: Pass = null;
    let merged: Report = { project: 0, global: 0, toDocs: [] };
    let reason: string | null = null;
    try {
      const body: Session = { title: 'Memory dreaming', location: { directory }, metadata: { hidden: true, openchamber: { kind } }, permissions };
      if (model) body.model = model;
      const created = createdSessionSchema.safeParse(await request('POST', sessions, { directory, body }));
      if (!created.success) throw new Error('OpenCode did not say which session it created');
      id = created.data;
      hidden.add(id);
      if (!await unchanged()) return;
      memory.beginDreamPass(id, ready);
      const prompt = buildDreamPrompt({
        directory, global: snapshot.global ?? null, project: snapshot.project ?? null,
        index: measureIndex({ global: snapshot.global ?? global, project: snapshot.project ?? candidate.entries ?? [] }),
      });
      await request('POST', `${sessions}/${id}/prompt`, { directory, body: { text: prompt } });
      merged = await wait(id, directory, controller.signal);
    } catch (error) {
      reason = controller.signal.aborted ? 'The pass did not finish in time' : failureMessage.parse(error);
      if (id) await request('POST', `${sessions}/${id}/interrupt`, { directory }).catch(() => null);
    } finally {
      clearTimer(timeout);
      if (id) {
        changes = await memory.endDreamPass(id);
        await request('DELETE', `${sessions}/${id}`).catch(() => { cleaned = false; });
      }
    }
    const results = await Promise.all(ready.map(async item => ({
      ...item, detached: !await memory.matchesDreamBinding(item.target, item.binding),
    })));
    if (changes?.conflict || results.some(item => item.detached)) reason = 'Memory target changed or is outside the dreaming pass';
    const finished = now();
    for (const { key, target, binding, entries, detached } of results) {
      const mutations = changes?.stores.get(memory.resolveTarget(target).key)?.mutations;
      if (detached && !mutations?.size) continue;
      await memory.recordDream(target, outcome(entries, mutations, key, reason, merged, finished), binding, detached);
      deps.emitMemoryChanged?.(key === 'project' ? { scope: 'project', projectId } : { scope: 'global' });
    }
    log(reason ? `pass in ${directory} failed: ${reason}` : `pass in ${directory} done`);
  }
  function schedule(ms: number) {
    if (stopped) return;
    if (timer) clearTimer(timer);
    timer = setTimer(() => { timer = null; void check(); }, ms);
    timer?.unref?.();
  }
  async function cycle() {
    let next = 3600000;
    try {
      if (!cleaned) await cleanup().catch(() => null);
      const settings = await deps.readSettings();
      if (settings?.agentMemoryToolEnabled !== true || settings.agentMemoryDreamingEnabled !== true) return;
      if (Object.keys(await active()).some(id => !hidden.has(id)) || (deps.memorySyncReady && !deps.memorySyncReady())) return;
      const work = await find(settings);
      if (!work) return;
      await run(settings, work);
      next = 60000;
    } catch (error) { log(`check failed: ${failureMessage.parse(error)}`); }
    finally { running = null; schedule(next); }
  }
  async function check() { return running ??= cycle(); }
  return {
    check,
    start() { if (stopped) { stopped = false; schedule(300000); } },
    stop() { stopped = true; if (timer) clearTimer(timer); timer = null; },
  };
};
