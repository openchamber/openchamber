import { isSessionNotFoundError, type SessionInfo, type SessionMessageInfo } from '@opencode/client';
import { z } from 'zod';
import { DateTime } from '../shared/luxon.js';
import { binding } from '../../native.js';
import type * as Move from '../../../contracts/lib/usage-history/move.js';
import type { HistoryFile, UsageTokens } from './history.js';

export const SETTLE_MS = 3600000;
const missing = z.object({ reason: z.literal('UnexpectedStatus'), cause: z.object({ status: z.literal(404) }) });
export const isSessionNotFound = (cause: unknown) => isSessionNotFoundError(cause) || missing.safeParse(cause).success;
const format = 'yyyy-MM-dd';
export const dayStart = (time: number, zone: string): number => DateTime.fromMillis(time, { zone }).set({ hour: 0, minute: 0, second: 0, millisecond: 0 }).toMillis();
export const dayKey = (time: number, zone: string): string => DateTime.fromMillis(time, { zone }).toFormat(format);
export const dayBounds = (key: string, zone: string) => {
  const start = DateTime.fromFormat(key, format, { zone });
  const end = DateTime.fromFormat(start.plus({ days: 1 }).toFormat(format), format, { zone });
  return { from: start.toMillis(), to: end.toMillis() };
};
export const statsTokens = binding<typeof Move.statsTokens>('usage.stats');
const zero: UsageTokens = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 };
type LogEvent = ReturnType<Move.UsageHistoryOpenCodeClient["experimental"]["session"]["log"]> extends AsyncIterable<infer Event> ? Event : never;
const entry = binding<(out: Move.SessionUsage, value: SessionMessageInfo | LogEvent, log: boolean, start: number, zero: UsageTokens) => void>('usage.entry');
export const readSessionUsage: typeof Move.readSessionUsage = async (client, session, signal) => {
  const out: Move.SessionUsage = { entries: [], isSubagent: Boolean(session.parentID), owners: null };
  const sessionID = session.id;
  const start = session.fork ? session.time.created : -Infinity;
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await client.message.list(cursor ? { sessionID, cursor, limit: 200 } : { sessionID, order: 'asc', limit: 200 }, { signal });
    for (const message of page.data) entry(out, message, false, start, zero);
    cursor = page.data.length ? page.cursor.next ?? undefined : undefined;
    if (!cursor || seen.has(cursor)) break;
    seen.add(cursor);
  }
  for await (const event of client.experimental.session.log({ sessionID }, { signal })) entry(out, event, true, start, zero);
  return out;
};
const transfer = binding<(...args: [...Parameters<typeof Move.transferSession>, typeof dayKey, typeof dayBounds]) => void>('usage.transfer');
export const transferSession: typeof Move.transferSession = (data, sessionID, from, to, usage, at) =>
  transfer(data, sessionID, from, to, usage, at, dayKey, dayBounds);

type Owners = Awaited<ReturnType<typeof Move.resolveOwners>>;
type Projects = HistoryFile['projects'];
type Listed = Parameters<typeof Move.resolveOwners>[2];
const discover = binding<(projects: Projects, out: Owners, entries: [string, readonly SessionInfo[]][], listed: Listed, known: ReadonlySet<string>) => [string, string[]][]>('usage.seen');
const place = binding<(projects: Projects, out: Owners, id: string, ids: string[], session: SessionInfo | null | undefined, known: ReadonlySet<string>) => void>('usage.resolve');
const finish = binding<(projects: Projects, out: Owners) => Owners>('usage.prune');
export const resolveOwners: typeof Move.resolveOwners = async (client, data, listed, known, signal) => {
  const out: Owners = { owners: { ...data.sessionProjects }, bounds: { ...data.sessionBounds }, moves: [], blocked: new Set(), failures: [] };
  for (const [sessionID, ids] of discover(data.projects, out, [...listed], listed, known)) {
    try {
      place(data.projects, out, sessionID, ids, await client.session.get({ sessionID }, { signal }), known);
    } catch (error) {
      const gone = isSessionNotFound(error);
      if (!gone) out.failures.push(error instanceof Error ? error : new Error(String(error)));
      place(data.projects, out, sessionID, ids, gone ? null : undefined, known);
    }
  }
  return finish(data.projects, out);
};
