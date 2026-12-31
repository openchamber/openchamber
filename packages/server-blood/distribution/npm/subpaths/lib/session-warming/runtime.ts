import { promises as fs, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { getConfigSourcePaths, readConfigFile } from '../opencode/config-files.js';
import { isRecord, toProviderEntity } from '../opencode/config-v2.js';
import { waitForPluginList } from '../opencode/location-plugins.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import type * as API from '../../../contracts/lib/session-warming/runtime.js';
import type { SessionWarmingSnapshot } from './contracts.js';
export type * from '../../../contracts/lib/session-warming/runtime.js';

export const DEFAULT_WARMING_MINUTES = 60;
export const WARMING_INTERVAL_MS = 240000;
export const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/);
export const warmingMinutesSchema = z.number().int().refine(value => [30, 60, 120, 180].includes(value));
const selection = z.object({ id: z.string(), providerID: z.string() });
const catalog = z.array(selection.extend({
  cost: z.array(z.unknown()).catch([]),
  family: z.string().nullish().catch(null), modelID: z.string().nullish().catch(null),
  limit: z.object({ context: z.number(), input: z.number().optional() }).nullish().catch(null),
  settings: z.looseObject({ cache: z.object({ ttl: z.string().optional() }).nullish() }).nullish(),
}));
const saved = z.object({
  enabled: z.boolean().catch(false), minutes: warmingMinutesSchema.catch(DEFAULT_WARMING_MINUTES),
  sessions: z.record(z.string(), z.unknown()).catch({}),
});
const savedSession = z.object({ directory: z.string().min(1), warmUntil: z.number().nullable().catch(null) });
const session = z.object({ sessionID: z.string().min(1) });
const event = z.discriminatedUnion('type', [
  z.object({ type: z.literal('server.connected') }),
  z.object({ type: z.literal('session.deleted'), properties: session }),
  z.object({ type: z.literal('session.status'), properties: session.extend({
    status: z.object({ type: z.enum(['busy', 'retry', 'idle']) }),
  }) }),
]);
const active = z.record(z.string(), z.unknown());
type Reader = Parameters<typeof API.readSessionModel>[0];
const readFiles = (directory: string) => getConfigSourcePaths(directory).flatMap(file => {
  try { return [readConfigFile(file)]; } catch { return []; }
});
const modelInfo = binding<(model: z.output<typeof selection>, rows: z.output<typeof catalog>, ttl: RegExp,
  priced: () => boolean) => Awaited<ReturnType<typeof API.readSessionModel>>>('core.warmingModel');
async function read(reader: Reader, route: string, directory?: string) {
  const headers = { Accept: 'application/json', ...reader.getOpenCodeAuthHeaders() };
  if (directory !== undefined) Object.assign(headers, { 'x-opencode-directory': encodeURIComponent(directory) });
  const response = await reader.fetchImpl(reader.buildOpenCodeUrl(route, ''), {
    headers, signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`OpenCode answered ${response.status}`);
  }
  return unwrapOpenCodeResponse(await response.json());
}
export const readSessionModel: typeof API.readSessionModel = async (reader, id, directory) => {
  const info = await read(reader, `/api/session/${encodeURIComponent(id)}`, directory);
  const selected = z.object({ model: selection }).safeParse(info).data?.model;
  if (!selected) return null;
  await waitForPluginList(async () => {
    const plugins = await read(reader, '/api/plugin', directory);
    return Array.isArray(plugins) ? plugins : [];
  });
  const models = catalog.safeParse(await read(reader, '/api/model', directory)).data ?? [];
  return modelInfo(selected, models, /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/, () =>
    (reader.readConfigFiles ?? readFiles)(directory).some(file => ['providers', 'provider'].some(key => {
      const section = file[key];
      return isRecord(section) && toProviderEntity(section[selected.providerID]).models?.[selected.id]?.cost !== undefined;
    })));
};

interface Entry {
  sessionId: string;
  directory: string;
  warmUntil: number | null;
  intervalMs: number;
  lastAt: number | null;
  pending: boolean;
  epoch: number;
  timer?: NodeJS.Timeout | undefined;
}
interface State {
  enabled: boolean;
  minutes: number;
  revision: number;
  sessions: Map<string, Entry>;
  activity: Map<string, { busy: boolean; idleAt: number | null }>;
}
type Effect = (name: 'cancel' | 'resume' | 'delay' | 'settle' | 'ping', entry: Entry, at: number | null) => void;
type Operation = 'enabled' | 'minutes' | 'connected' | 'deleted' | 'forget' | 'add' | 'status' | 'settled';
type Input = number | boolean | null | Entry | { sessionId: string; busy?: boolean };
const change = binding<(state: State, op: Operation, input: Input, now: number, effect: Effect) => boolean>('core.warmingState');
const view = binding<{
  (state: State, save: true): string;
  (state: State, save: false): SessionWarmingSnapshot;
}>('core.warmingView');
function entry(sessionId: string, directory: string, warmUntil: number | null): Entry {
  return { sessionId, directory, warmUntil, intervalMs: WARMING_INTERVAL_MS, lastAt: null, pending: false, epoch: 0 };
}
export const createSessionWarmingRuntime: typeof API.createSessionWarmingRuntime = options => {
  const { dataDir, broadcast, fetchImpl = fetch, buildOpenCodeUrl, getOpenCodeAuthHeaders } = options;
  const reader = { ...options, fetchImpl };
  const file = join(dataDir, 'session-warming.json');
  const state: State = {
    enabled: false, minutes: DEFAULT_WARMING_MINUTES, revision: Date.now(), sessions: new Map(), activity: new Map(),
  };
  let stopped = false;
  let writes = Promise.resolve();
  const snapshot = () => view(state, false);
  function apply(op: Operation, input: Input) {
    if (!change(state, op, input, Date.now(), effect)) return;
    const data = view(state, true);
    writes = writes.then(async () => {
      await fs.mkdir(dataDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await fs.writeFile(temp, data, 'utf8');
      await fs.rename(temp, file);
    }).catch(error => console.warn('[session-warming] failed to save:', error?.message ?? error));
    broadcast?.({ type: 'openchamber:session-warming', properties: snapshot() });
  }
  const current = (row: Entry, epoch: number) => !stopped && state.sessions.get(row.sessionId) === row && row.epoch === epoch;
  function cancel(row: Entry) {
    clearTimeout(row.timer);
    row.timer = undefined;
    row.pending = false;
    row.epoch++;
  }
  function arm(row: Entry, at: number, run: (row: Entry, epoch: number) => Promise<void>) {
    cancel(row);
    const epoch = row.epoch;
    row.timer = setTimeout(() => {
      row.timer = undefined;
      if (current(row, epoch)) void run(row, epoch);
    }, Math.max(0, at - Date.now()));
  }
  async function settle(row: Entry, epoch: number) {
    const live = active.safeParse(await read(reader, '/api/session/active').catch(() => null)).data;
    if (!current(row, epoch)) return;
    if (!live) arm(row, Date.now() + 30000, settle);
    else apply('settled', { sessionId: row.sessionId, busy: Boolean(live[row.sessionId]) });
  }
  function schedule(row: Entry, at: number) {
    if (row.warmUntil === null || at >= row.warmUntil) cancel(row);
    else arm(row, at, ping);
  }
  async function ping(row: Entry, epoch: number) {
    if (row.warmUntil === null || Date.now() >= row.warmUntil) return cancel(row);
    row.pending = true;
    const route = `/api/session/${encodeURIComponent(row.sessionId)}/generate`;
    let gone = false;
    try {
      const response = await fetchImpl(`${buildOpenCodeUrl(route, '')}?${new URLSearchParams({ directory: row.directory })}`, {
        method: 'POST', signal: AbortSignal.timeout(120000),
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...getOpenCodeAuthHeaders() },
        body: JSON.stringify({ prompt: 'This is a keep-alive request. Do not perform any work or use tools. Reply with exactly: OK' }),
      });
      await response.body?.cancel().catch(() => undefined);
      gone = response.status === 404;
      if (!gone && !response.ok) throw new Error(`OpenCode answered ${response.status}`);
    } catch (error) {
      console.warn(`[session-warming] could not warm ${row.sessionId}:`, error instanceof Error ? error.message : error);
    }
    if (!current(row, epoch)) return;
    if (gone) return apply('forget', { sessionId: row.sessionId });
    row.lastAt = Date.now();
    schedule(row, row.lastAt + row.intervalMs);
  }
  const effect: Effect = (name, row, at) => {
    if (name === 'settle') return void settle(row, row.epoch);
    if (name === 'delay') return arm(row, at ?? Date.now(), settle);
    if (name === 'ping') return schedule(row, at ?? Date.now());
    cancel(row);
    if (name === 'cancel') return;
    const epoch = row.epoch;
    row.pending = true;
    if (at !== null) row.lastAt = at;
    void readSessionModel(reader, row.sessionId, row.directory).catch(() => null).then(model => {
      if (!current(row, epoch)) return;
      row.pending = false;
      row.intervalMs = model?.cacheLifetimeMs ? model.cacheLifetimeMs * 0.9 : WARMING_INTERVAL_MS;
      schedule(row, at === null ? Date.now() : Math.max(Date.now(), at + row.intervalMs));
    });
  };
  function start() {
    let raw: string;
    try { raw = readFileSync(file, 'utf8'); }
    catch (error) {
      if (!isRecord(error) || error.code !== 'ENOENT') console.warn('[session-warming] could not read the saved state:', error);
      return;
    }
    let data;
    try { data = saved.parse(JSON.parse(raw)); }
    catch (error) {
      const backup = `${file}.corrupt-${Date.now()}`;
      try { renameSync(file, backup); }
      catch { console.warn('[session-warming] could not move unreadable state'); }
      console.warn(`[session-warming] state file was unreadable and moved to ${backup}: ${error instanceof Error ? error.message : error}`);
      return;
    }
    state.enabled = data.enabled;
    state.minutes = data.minutes;
    if (!state.enabled) return;
    for (const [id, value] of Object.entries(data.sessions)) {
      const parsed = savedSession.safeParse(value).data;
      if (!parsed || !sessionIdSchema.safeParse(id).success) continue;
      const row = entry(id, parsed.directory, parsed.warmUntil);
      state.sessions.set(id, row);
      if (row.warmUntil === null || row.warmUntil > Date.now()) arm(row, Date.now() + 30000, settle);
    }
    if (state.sessions.size) console.log(`[session-warming] resumed ${state.sessions.size} warmed session(s)`);
  }
  return {
    start, snapshot,
    setEnabled(enabled) { apply('enabled', enabled); return snapshot(); },
    setMinutes(minutes) { apply('minutes', minutes); return snapshot(); },
    setSessionWarm(id, directory, warm) {
      if (!state.enabled) return { error: 'disabled' };
      apply(warm ? 'add' : 'forget', entry(id, directory, null));
      return snapshot();
    },
    isSessionWarm(id, lifetime) {
      const until = state.sessions.get(id)?.warmUntil;
      return until != null && Date.now() < until + lifetime;
    },
    processPayload(payload) {
      if (stopped || !state.enabled) return;
      const parsed = event.safeParse(payload).data;
      if (!parsed) return;
      if (parsed.type === 'server.connected') return apply('connected', null);
      const sessionId = parsed.properties.sessionID;
      if (parsed.type === 'session.deleted') apply('deleted', { sessionId });
      else apply('status', { sessionId, busy: parsed.properties.status.type !== 'idle' });
    },
    stop() {
      stopped = true;
      for (const row of state.sessions.values()) cancel(row);
      return writes;
    },
  };
};
