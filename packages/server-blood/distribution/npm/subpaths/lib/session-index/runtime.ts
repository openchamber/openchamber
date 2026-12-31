import { OpenCode } from '@opencode/client';
import { z } from 'zod';
import { binding } from '../../native.js';
import { createSessionIndex, toIndexedSession, type IndexedSession, type SessionIndexChange } from './index.js';
import { registerSessionIndexRoutes } from './routes.js';
import type { createSessionIndexRuntime as Create } from '../../../contracts/lib/session-index/runtime.js';
import type { JsonValue } from '../shared/json-values.js';

type Runtime = ReturnType<typeof Create>;
type Hidden = Parameters<typeof Create>[0]['hiddenSessions'];
type Leads = Awaited<ReturnType<Runtime['listLeads']>>;
type Roots = NonNullable<Awaited<ReturnType<Runtime['listRootSessions']>>>;
const list = binding<{
  (mode: 'inventory', rows: IndexedSession[], out: Map<string, string>): Map<string, string>;
  (mode: 'roots', rows: IndexedSession[], out: Roots): Roots;
  (mode: 'leads' | 'fallback', rows: IndexedSession[], out: Leads, hidden: Hidden, seen?: Set<string>): Leads;
}>('core.indexList');
const json: z.ZodType<JsonValue> = z.json();
const next = z.string().min(1).nullish();
const page = z.object({ data: z.array(json), cursor: z.object({ next }).nullish(), next });
const envelope = z.object({ data: json });
const delays = [1000, 2000, 4000, 10000, 30000];
const timeout = () => AbortSignal.timeout(15000);
const newest = (a: IndexedSession, b: IndexedSession) => b.updated - a.updated || Buffer.compare(Buffer.from(b.id), Buffer.from(a.id));

export const createSessionIndexRuntime: typeof Create = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, globalEventHub, readArchiveOverlay, hiddenSessions, observeHidden,
}) => {
  const listeners = new Set<(change?: SessionIndexChange) => void>();
  let connection = 0;
  let connected = false;
  let timer: NodeJS.Timeout | undefined;
  async function get(route: string) {
    const response = await fetch(buildOpenCodeUrl(route, ''), { headers: getOpenCodeAuthHeaders(), signal: timeout() });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`${route} answered ${response.status}`);
    return json.parse(await response.json());
  }
  const index = createSessionIndex({
    readArchiveOverlay,
    async listPage(cursor) {
      const suffix = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
      const result = page.parse(await get(`/api/session?limit=500${suffix}`));
      return { data: result.data, next: (result.cursor ? result.cursor.next : result.next) ?? null };
    },
    async getSession(id) {
      const raw = await get(`/api/session/${encodeURIComponent(id)}`);
      if (raw === undefined) return null;
      const parsed = envelope.safeParse(raw);
      const row = parsed.success ? parsed.data.data : raw;
      if (row === null) throw new Error('Empty session record');
      return row;
    },
    onEntry(row, raw) {
      if (row.hidden) hiddenSessions.add(row.id);
      if (row.hidden && row.kind === 'lead-review') observeHidden?.(raw);
    },
    onChange(change) { for (const listener of listeners) listener(change); },
    onStale() { schedule(connection, 0); },
  });
  function schedule(epoch: number, attempt: number) {
    if (!connected || epoch !== connection || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void rebuild(epoch, attempt + 1);
    }, delays[Math.min(delays.length - 1, attempt)]).unref();
  }
  async function rebuild(epoch: number, attempt: number) {
    if (!await index.rebuild()) schedule(epoch, attempt);
  }
  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    connection++;
  }
  function markStale() {
    connected = false;
    cancel();
    index.markStale();
  }
  globalEventHub.subscribeStatus(status => {
    if (status.type === 'connect') {
      connected = true;
      cancel();
      void rebuild(connection, 0);
    } else if (status.type === 'disconnect' || status.type === 'error') markStale();
  });
  async function listLeads(signal: AbortSignal) {
    const settled = index.state() !== 'empty' && await index.whenSettled();
    signal.throwIfAborted();
    if (settled) return list('leads', Array.from(index.leads()).sort(newest), [], hiddenSessions);
    const client = OpenCode.make({ baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers: getOpenCodeAuthHeaders(), fetch });
    const overlay = await readArchiveOverlay();
    const seen = new Set<string>();
    const cursors = new Set<string>();
    const leads: Leads = [];
    let cursor: string | undefined;
    for (let count = 0; count < 10000; count++) {
      signal.throwIfAborted();
      const result = page.parse(await client.session.list({ parentID: null, limit: 200, cursor }, { signal: AbortSignal.any([signal, timeout()]) }));
      const rows = result.data.map(value => {
        const row = toIndexedSession(value, overlay);
        if (!row) throw new Error('Invalid session record');
        return row;
      });
      list('fallback', rows, leads, hiddenSessions, seen);
      cursor = (result.cursor ? result.cursor.next : result.next) ?? undefined;
      if (!cursor) return leads;
      if (cursors.has(cursor) || !rows.length) throw new Error('Session list pagination did not advance');
      cursors.add(cursor);
    }
    throw new Error('Session list pagination did not settle');
  }
  const noteArchiveChange = (id: string) => index.touch(id);
  return {
    index, listLeads, markStale, noteArchiveChange,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    observeWirePayload: payload => index.observe(payload),
    sessionHooks: notifyArchive => ({
      indexCreated: index.created,
      onSessionArchived(id, archivedAt) {
        noteArchiveChange(id);
        notifyArchive(id, archivedAt);
      },
    }),
    registerRoutes: app => registerSessionIndexRoutes(app, index, id => hiddenSessions.has(id)),
    async listRootSessions() { return await index.whenSettled() ? list('roots', Array.from(index.entries()), []) : null; },
    async readInventory() { return await index.whenSettled() ? list('inventory', Array.from(index.entries()), new Map()) : null; },
  };
};
