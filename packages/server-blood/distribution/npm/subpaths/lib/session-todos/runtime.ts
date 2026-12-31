import { promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import type { createSessionTodosRuntime as Create, flagFromConfig as Config, flagFromOverrides as Env,
  flagOnByDefault as Default, SessionTodo, SessionTodosEvent } from '../../../contracts/lib/session-todos/runtime.js';

export const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/);
const todo = z.object({
  content: z.string().min(1).transform(value => value.slice(0, 2000)),
  status: z.enum(['pending', 'in_progress', 'completed', 'cancelled']).catch('pending'),
});
const items = z.array(z.unknown());
const stored = z.object({ directory: z.string(), todos: items, checkedThrough: z.number().nullable(), updatedAt: z.number() });
const file = z.object({ version: z.literal(1), sessions: z.record(z.string(), z.unknown()) });
const experimental = z.looseObject({ todo: z.boolean().optional(), all_flags: z.unknown() });
const document = z.object({ type: z.string(), info: z.object({ experimental: experimental.nullish().catch(undefined) }).nullish() });
const info = z.object({ version: z.string() });
const session = z.object({ revert: z.object({ messageID: z.string() }).nullish() });
const time = z.object({ created: z.number(), completed: z.number().optional().catch(undefined) });
const message = z.object({ time, content: items.catch([]) });
const page = z.object({ data: items, cursor: z.object({ next: z.string().nullish() }).nullish() });
const text = z.string().optional().catch(undefined);
const input = z.object({ todos: z.unknown().optional() }).optional().catch(undefined);
const wire = z.object({
  type: z.enum(['session.tool.input.started', 'session.tool.called', 'session.tool.success', 'session.tool.failed',
    'session.revert.staged', 'session.revert.cleared', 'session.revert.committed', 'session.deleted', 'config.updated']),
  created: z.number().optional().catch(undefined),
  data: z.object({ sessionID: z.string().trim().optional().catch(undefined), id: text, name: text, metadata: input, input }).catch({}),
  location: z.object({ directory: z.string().trim().optional() }).nullish().catch(undefined),
});
type Stored = Omit<z.infer<typeof stored>, 'todos'> & { todos: SessionTodo[]; generation: number; verified: boolean };
type Open = { sessionId: string; directory: string; todos: SessionTodo[] | null };
type Search = { boundary: number | null; through: number | null; newest: number | null };
type State = {
  records: Map<string, Stored>; calls: Map<string, Open>; observed: Set<string>; flags: Map<string, Promise<boolean>>;
  generation: number; revision: number; version: Promise<string> | null; broadcast: (event: SessionTodosEvent) => void;
  persist: () => void; parse: typeof parse; trim: typeof trim;
};
const flag = binding<{
  (mode: 'version', version: string): boolean;
  (mode: 'config' | 'env', values: (z.infer<typeof document> | string | undefined)[]): boolean | undefined;
}>('core.todoFlag');
const event = binding<(state: State, row: z.infer<typeof wire> | null) => void>('core.todoEvent');
const scan = binding<(search: Search, rows: (z.infer<typeof message> | undefined)[], validate: typeof parse) =>
  SessionTodo[] | null | undefined>('core.todoPage');
const commit = binding<(state: State, id: string, before: Stored | undefined, directory: string,
  todos: SessionTodo[] | null, at: number | null) => void>('core.todoCommit');
export const flagFromOverrides: typeof Env = value => flag('env', (value ?? '').split(','));
export const flagFromConfig: typeof Config = entries => flag('config', entries.map(entry => document.safeParse(entry).data));
export const flagOnByDefault: typeof Default = version => flag('version', version);

function parse(value: NonNullable<z.infer<typeof input>>['todos']) {
  const rows = items.safeParse(value).data;
  if (!rows) return null;
  const result: SessionTodo[] = [];
  for (const item of rows) {
    const checked = todo.safeParse(item).data;
    if (checked) result.push(checked);
    if (result.length === 200) break;
  }
  return result;
}
function trim(records: Map<string, Stored>, limit: number) {
  const ordered = Array.from(records).sort((a, b) => a[1].updatedAt - b[1].updatedAt);
  for (const [id] of ordered.slice(0, records.size - limit)) records.delete(id);
}
export const createSessionTodosRuntime: typeof Create = ({
  dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, globalEventHub, getFlagOverrides, isSpaceDirectory,
  broadcast = () => {}, fetchImpl = fetch,
}) => {
  const filename = path.join(dataDir, 'session-todos.json');
  const state: State = {
    records: new Map(), calls: new Map(), flags: new Map(), observed: new Set(), version: null,
    revision: Date.now(), generation: 0, broadcast, persist, parse, trim,
  };
  const reads = new Map<string, Promise<void>>();
  const unsubscribe: (() => void)[] = [];
  let lane = Promise.resolve();
  let writes = Promise.resolve();
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  function flush() {
    const sessions = Object.fromEntries(Array.from(state.records, ([id, { directory, todos, checkedThrough, updatedAt }]) =>
      [id, { directory, todos, checkedThrough, updatedAt }]));
    const payload = JSON.stringify({ version: 1, sessions });
    writes = writes.then(async () => {
      await fs.mkdir(dataDir, { recursive: true });
      const tmp = `${filename}.${process.pid}.tmp`;
      await fs.writeFile(tmp, payload, 'utf8');
      await fs.rename(tmp, filename);
    }).catch(error => console.warn('[session-todos] failed to save:', error?.message ?? error));
  }
  function persist() {
    if (!timer && !stopped) timer = setTimeout(() => { timer = undefined; flush(); }, 1000);
  }
  async function load() {
    const raw = await fs.readFile(filename, 'utf8').catch(error => {
      if (error?.code !== 'ENOENT') console.warn('[session-todos] failed to read:', error?.message ?? error);
    });
    if (!raw) return;
    let data: z.infer<typeof file> | undefined;
    try { data = file.safeParse(JSON.parse(raw)).data; } catch { return; }
    if (!data) return;
    for (const [id, value] of Object.entries(data.sessions)) {
      const record = stored.safeParse(value).data;
      if (!record || !sessionIdSchema.safeParse(id).success || state.records.has(id)) continue;
      state.records.set(id, { ...record, todos: parse(record.todos) ?? [], verified: false, generation: ++state.generation });
    }
  }
  async function get(route: string, directory = '', query?: URLSearchParams) {
    const url = buildOpenCodeUrl(route, '');
    const headers = { Accept: 'application/json', ...getOpenCodeAuthHeaders() };
    if (directory) Object.assign(headers, { 'x-opencode-directory': encodeURIComponent(directory) });
    const response = await fetchImpl(query ? `${url}?${query}` : url, { method: 'GET', headers, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`${route} answered ${response.status}`);
    return unwrapOpenCodeResponse(await response.json());
  }
  async function readFlag(directory: string) {
    const override = flagFromOverrides(getFlagOverrides());
    if (override !== undefined) return override;
    const config = flagFromConfig(items.parse(await get('/api/config', directory)));
    if (config !== undefined) return config;
    state.version ??= get('/api/info').then(value => info.parse(value).version);
    void state.version.catch(() => { state.version = null; });
    return flagOnByDefault(await state.version);
  }
  async function enabled(directory: string) {
    if (state.observed.has(directory)) return true;
    const existing = state.flags.get(directory);
    if (existing) return existing;
    const pending = readFlag(directory);
    state.flags.set(directory, pending);
    void pending.catch(() => { if (state.flags.get(directory) === pending) state.flags.delete(directory); });
    return pending;
  }
  async function history(id: string, directory: string, before?: Stored) {
    if (stopped) return;
    const route = `/api/session/${encodeURIComponent(id)}`;
    const revert = session.parse(await get(route)).revert?.messageID;
    const boundary = revert ? message.parse(await get(`${route}/message/${encodeURIComponent(revert)}`)).time.created : null;
    const search: Search = { boundary, through: before?.checkedThrough ?? null, newest: null };
    const seen = new Set<string>();
    let cursor: string | null | undefined;
    for (;;) {
      const query = new URLSearchParams({ limit: '50', ...(cursor ? { cursor } : { order: 'desc' }), type: 'assistant' });
      const result = page.parse(await get(`${route}/message`, '', query));
      const rows = result.data.map(value => message.safeParse(value).data);
      const todos = scan(search, rows, parse);
      cursor = result.cursor?.next;
      if (todos !== undefined || !result.data.length || !cursor || seen.has(cursor)) {
        commit(state, id, before, directory, todos === undefined ? [] : todos, search.newest);
        return;
      }
      seen.add(cursor);
    }
  }
  function refresh(id: string, directory: string) {
    const existing = reads.get(id);
    if (existing) return existing;
    const previous = state.records.get(id);
    const run = lane.then(() => history(id, directory, previous));
    lane = run.catch(() => {});
    const tracked = run.finally(() => { if (reads.get(id) === tracked) reads.delete(id); });
    reads.set(id, tracked);
    return tracked;
  }
  const processPayload: ReturnType<typeof Create>['processPayload'] = payload => {
    if (stopped) return;
    const row = wire.safeParse(payload).data;
    if (row) event(state, row);
  };
  const onConnected = () => event(state, null);
  return {
    processPayload, onConnected,
    async read(id, directory) {
      if (isSpaceDirectory(directory) || !await enabled(directory)) return { revision: state.revision, state: 'off' };
      if (!state.records.get(id)?.verified) await refresh(id, directory);
      return { revision: state.revision, state: 'ready', todos: state.records.get(id)?.todos ?? [] };
    },
    async start() {
      await load();
      unsubscribe.push(globalEventHub.subscribeEvent(row => processPayload(row?.payload)));
      unsubscribe.push(globalEventHub.subscribeStatus(status => { if (status?.type === 'connect') onConnected(); }));
    },
    async stop() {
      stopped = true;
      for (const end of unsubscribe.splice(0)) end?.();
      if (timer) { clearTimeout(timer); timer = undefined; flush(); }
      await writes;
    },
  };
};
