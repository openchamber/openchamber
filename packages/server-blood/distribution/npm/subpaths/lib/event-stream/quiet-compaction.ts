import { z } from 'zod';
import { binding } from '../../native.js';
import type { JsonValue } from './contracts.js';
import type { createQuietCompaction as Create } from '../../../contracts/lib/event-stream/quiet-compaction.js';

const number = z.number().optional().catch(undefined);
const clock = z.object({ time: z.object({ idle: number, viewed: number }) });
const event = z.object({
  type: z.string(), created: number, location: z.json().optional(),
  data: z.object({
    sessionID: z.string().min(1), inboxID: z.string().optional().catch(undefined),
    item: z.object({ type: z.string() }).optional().catch(undefined),
  }),
});
const active = z.record(z.string(), z.unknown());
const wrapped = z.object({ data: active }).passthrough();
type QuietState = {
  now: () => number; serial: number; inputs: Set<string>; starts: Map<string, number>; running: Set<string>;
  quiet: Map<string, object>; pending: Map<string, object>;
};
const mark = binding<(state: QuietState, id: string, time?: z.infer<typeof clock>['time'] | { failed: true }, start?: number, since?: number | null) =>
  number | null | undefined>('core.quietMark');
const check = binding<(state: QuietState, id: string) => boolean>('core.quietCheck');
const admit = binding<(state: QuietState, id: string, input: JsonValue, row: z.infer<typeof event>,
  settle: (sessionID: string, read: boolean, idle: number, failed: boolean) => void) => JsonValue[]>('core.quietAdmit');

export const createQuietCompaction: typeof Create = ({
  client, now = Date.now, unreadSince = async () => null, onSettled, warn = (...args) => console.warn(...args),
}) => {
  const state = {
    now, serial: 0, inputs: new Set<string>(), starts: new Map<string, number>(), running: new Set<string>(),
    quiet: new Map<string, object>(), pending: new Map<string, object>(),
  };
  const isQuiet = (id: string) => check(state, id);
  const unmark = (id: string) => { state.pending.delete(id); };
  async function begin(sessionID: string) {
    const start = mark(state, sessionID);
    if (start === null) return;
    const before = async () => Promise.all([
      client().session.get({ sessionID }, { signal: AbortSignal.timeout(5000) }).then(value => clock.parse(value).time),
      unreadSince(),
    ]);
    const [time, since] = await before().catch((error: Error) => {
      warn('[quiet-compaction] could not read whether the session was read:', error.message);
      return [{ failed: true }, null] as const;
    });
    mark(state, sessionID, time, start, since);
  }
  function settle(sessionID: string, read: boolean, idle: number, failed: boolean) {
    if (failed) warn(`[quiet-compaction] a compaction of ${sessionID} failed`);
    async function view() { await client().session.view({ sessionID, idle }); }
    if (read) void view().catch((error: Error) => warn('[quiet-compaction] could not keep the session read:', error.message));
    onSettled?.(sessionID);
  }
  const visible = (values: z.infer<typeof active>) => Object.fromEntries(Object.entries(values).filter(([id]) => !isQuiet(id)));
  function filterActive<T>(body: T) {
    if (!state.quiet.size && !state.pending.size) return body;
    const result = wrapped.safeParse(body);
    if (result.success) return { ...result.data, data: visible(result.data.data) };
    const bare = active.safeParse(body);
    return bare.success ? visible(bare.data) : body;
  }
  return {
    mark: begin, isQuiet, unmark, filterActive,
    admit(input) {
      const parsed = event.safeParse(input);
      if (!parsed.success) return [input];
      return admit(state, parsed.data.data.sessionID, input, parsed.data, settle);
    },
    registerRoutes(app) {
      app.post<unknown, { sessionID: string }>('/api/session/:sessionID/compact', async (req, res, next) => {
        const id = req.params.sessionID;
        await begin(id);
        if (req.destroyed) return unmark(id);
        res.on('close', () => { if (!res.writableFinished || res.statusCode >= 400) unmark(id); });
        next();
      });
      app.get('/api/session/active', (_req, res, next) => {
        const send = res.json.bind(res);
        res.json = body => send(filterActive(body));
        next();
      });
    },
    reset() { state.running.clear(); state.pending.clear(); },
  };
};
