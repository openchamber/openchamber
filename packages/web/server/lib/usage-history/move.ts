import { isSessionNotFoundError } from '@opencode/client';
import { z } from 'zod';
import type { OpenCode, SessionInfo, SessionMessageInfo, SessionStatsInfo } from '@opencode/client';
import { DateTime } from '../shared/luxon.js';
import {
  addProjectDays,
  emptyProjectDay,
  hasProjectDayUsage,
  nonnegativeCount,
  subtractProjectDay,
  type HistoryFile,
  type ModelUsage,
  type ProjectDay,
  type ProjectState,
  type SessionBounds,
  type UsageTokens,
} from './history.js';

export type UsageHistoryOpenCodeClient = ReturnType<typeof OpenCode.make>;
export type DeadlineRunner = <T>(read: (signal: AbortSignal) => Promise<T>, timeoutMs?: number) => Promise<T>;

export const SETTLE_MS = 60 * 60 * 1000;

const MESSAGE_PAGE_SIZE = 200;
const MIDNIGHT = { hour: 0, minute: 0, second: 0, millisecond: 0 };
const ZERO_TOKENS: UsageTokens = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 };

const notFoundStatusSchema = z.object({
  reason: z.literal('UnexpectedStatus'),
  cause: z.object({ status: z.literal(404) }),
});

export const isSessionNotFound = (cause: unknown) =>
  isSessionNotFoundError(cause) || notFoundStatusSchema.safeParse(cause).success;

export const dayStart = (time: number, zone: string) =>
  DateTime.fromMillis(time, { zone }).set(MIDNIGHT).toMillis();

export const dayKey = (time: number, zone: string) =>
  DateTime.fromMillis(time, { zone }).toFormat('yyyy-MM-dd');

export const dayBounds = (key: string, zone: string) => {
  const start = DateTime.fromFormat(key, 'yyyy-MM-dd', { zone });
  const next = DateTime.fromFormat(start.plus({ days: 1 }).toFormat('yyyy-MM-dd'), 'yyyy-MM-dd', { zone });
  return { from: start.toMillis(), to: next.toMillis() };
};

export const statsTokens = (tokens: SessionStatsInfo['tokens']): UsageTokens => ({
  input: nonnegativeCount(tokens.input),
  output: nonnegativeCount(tokens.output),
  reasoning: nonnegativeCount(tokens.reasoning),
  cacheRead: nonnegativeCount(tokens.cache.read),
  cacheWrite: nonnegativeCount(tokens.cache.write),
});

const readSessionMessages = async (
  opencode: UsageHistoryOpenCodeClient,
  sessionID: string,
  signal: AbortSignal,
) => {
  const messages: SessionMessageInfo[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  do {
    if (cursor) seenCursors.add(cursor);
    const page = await opencode.message.list(
      cursor
        ? { sessionID, cursor, limit: MESSAGE_PAGE_SIZE }
        : { sessionID, limit: MESSAGE_PAGE_SIZE, order: 'asc' },
      { signal },
    );
    messages.push(...page.data);
    const next = page.data.length > 0 ? page.cursor.next ?? undefined : undefined;
    cursor = next && !seenCursors.has(next) ? next : undefined;
  } while (cursor);
  return messages;
};

interface UsageEntry {
  type: 'prompt' | 'step' | 'compaction';
  time: number;
  settledAt: number;
  model: Pick<ModelUsage, 'providerID' | 'modelID' | 'variant'> | null;
  tokens: UsageTokens;
  cost: number;
}

export interface SessionUsage {
  entries: UsageEntry[];
  isSubagent: boolean;
  owners: { since: number; projectIDs: string[] } | null;
}

export const readSessionUsage = async (
  opencode: UsageHistoryOpenCodeClient,
  session: SessionInfo,
  signal: AbortSignal,
): Promise<SessionUsage> => {
  const entries: UsageEntry[] = [];
  const forkedAt = session.fork ? session.time.created : -Infinity;
  for (const message of await readSessionMessages(opencode, session.id, signal)) {
    const time = message.time.created;
    if (!Number.isFinite(time) || time < forkedAt) continue;
    if (message.type === 'user') {
      entries.push({ type: 'prompt', time, settledAt: time, model: null, tokens: ZERO_TOKENS, cost: 0 });
    } else if (message.type === 'assistant') {
      const { providerID, id: modelID, variant } = message.model;
      entries.push({
        type: 'step',
        time,
        settledAt: message.time.completed ?? time,
        model: providerID && modelID ? { providerID, modelID, variant: variant || null } : null,
        tokens: message.tokens ? statsTokens(message.tokens) : ZERO_TOKENS,
        cost: nonnegativeCount(message.cost ?? 0),
      });
    }
  }
  let owners: SessionUsage['owners'] = null;
  for await (const event of opencode.experimental.session.log({ sessionID: session.id }, { signal })) {
    if (event.type === 'session.created') owners = { since: event.created, projectIDs: [event.data.projectID] };
    else if (event.type === 'session.moved') owners?.projectIDs.push(event.data.projectID);
    else if (event.type === 'session.usage.recorded' && event.data.source === 'compaction') {
      entries.push({
        type: 'compaction',
        time: event.created,
        settledAt: event.created,
        model: null,
        tokens: statsTokens(event.data.tokens),
        cost: nonnegativeCount(event.data.cost),
      });
    }
  }
  return { entries, isSubagent: Boolean(session.parentID), owners };
};

const usageByDay = (
  usage: SessionUsage,
  zone: string,
  isCounted: (entry: UsageEntry) => boolean,
  isSettled: (entry: UsageEntry) => boolean,
) => {
  const days = new Map<string, ProjectDay>();
  for (const entry of usage.entries) {
    if (!isCounted(entry)) continue;
    const settled = isSettled(entry);
    const tokens = settled ? entry.tokens : ZERO_TOKENS;
    const cost = settled ? entry.cost : 0;
    const steps = entry.type === 'step' ? 1 : 0;
    const date = dayKey(entry.time, zone);
    const day = days.get(date) ?? emptyProjectDay();
    const next = addProjectDays(day, {
      sessions: 0,
      subagents: 0,
      prompts: entry.type === 'prompt' && !usage.isSubagent ? 1 : 0,
      steps,
      models: entry.model ? [{ ...entry.model, steps, tokens, cost }] : [],
      unattributed: entry.model ? { tokens: ZERO_TOKENS, cost: 0 } : { tokens, cost },
    });
    if (entry.type !== 'compaction') next[usage.isSubagent ? 'subagents' : 'sessions'] = 1;
    days.set(date, next);
  }
  return days;
};

const recordedUsage = (usage: SessionUsage, source: ProjectState | undefined, bounds: SessionBounds, zone: string) => {
  const { from = -Infinity, through = -Infinity } = bounds;
  const cursor = source?.cursor ?? -Infinity;
  const read = cursor === -Infinity ? undefined : source?.read;
  return usageByDay(
    usage,
    zone,
    ({ time }) => time >= from && time < Math.max(through, cursor, read?.to ?? -Infinity),
    ({ time, settledAt }) => settledAt <= through || (time < cursor
      ? settledAt < dayBounds(dayKey(time, zone), zone).to + SETTLE_MS
      : settledAt <= (read?.answeredAt[dayKey(time, zone)] ?? -Infinity)),
  );
};

export const transferSession = (
  data: HistoryFile,
  sessionID: string,
  fromProjectID: string,
  toProjectID: string,
  usage: SessionUsage,
  at: number,
) => {
  const zone = data.timeZone;
  const source = data.projects[fromProjectID];
  const bounds = { ...data.sessionBounds?.[sessionID] };
  if (bounds.from !== undefined && usage.owners) {
    const { since, projectIDs } = usage.owners;
    const before = projectIDs.length > 1 && projectIDs.at(-1) === toProjectID ? projectIDs.slice(0, -1) : projectIDs;
    if (before.every((projectID) => projectID === fromProjectID)) bounds.from = Math.min(bounds.from, since);
  }

  const sourceBaselines = data.baselines[fromProjectID] ?? {};
  for (const [date, recorded] of recordedUsage(usage, source, bounds, zone)) {
    const baseline = sourceBaselines[date];
    if (baseline) sourceBaselines[date] = subtractProjectDay(baseline, recorded);
    const day = data.days[date];
    const kept = day?.[fromProjectID];
    if (!day || !kept) continue;
    const next = subtractProjectDay(kept, recorded);
    if (hasProjectDayUsage(next)) day[fromProjectID] = next;
    else delete day[fromProjectID];
    if (Object.keys(day).length === 0) delete data.days[date];
  }

  const from = bounds.from ?? -Infinity;
  const current = usageByDay(usage, zone, ({ time }) => time >= from && time < at, ({ settledAt }) => settledAt <= at);
  const cursor = data.projects[toProjectID]?.cursor ?? null;
  const openFrom = cursor === null ? null : dayKey(cursor, zone);
  const baselines = data.baselines[toProjectID] ?? {};
  for (const [date, moved] of current) {
    const day = data.days[date] ?? {};
    day[toProjectID] = addProjectDays(day[toProjectID] ?? emptyProjectDay(), moved);
    data.days[date] = day;
    if (openFrom === null || date >= openFrom) baselines[date] = addProjectDays(baselines[date] ?? emptyProjectDay(), moved);
  }
  if (Object.keys(baselines).length > 0) data.baselines[toProjectID] = baselines;

  data.sessionProjects = { ...data.sessionProjects, [sessionID]: toProjectID };
  data.sessionBounds = { ...data.sessionBounds, [sessionID]: { ...bounds, through: at } };
};

export interface SessionMove {
  session: SessionInfo;
  from: string;
  to: string;
}

export const resolveOwners = async (
  opencode: UsageHistoryOpenCodeClient,
  data: HistoryFile,
  listed: ReadonlyMap<string, readonly SessionInfo[]>,
  knownProjects: ReadonlySet<string>,
  signal: AbortSignal,
) => {
  const owners = { ...data.sessionProjects };
  const bounds = { ...data.sessionBounds };
  const moves: SessionMove[] = [];
  const blocked = new Set<string>();
  const failures: Error[] = [];

  const place = (session: SessionInfo, projectID: string) => {
    const previous = owners[session.id];
    if (previous === projectID) return;
    if (previous) {
      moves.push({ session, from: previous, to: projectID });
      return;
    }
    owners[session.id] = projectID;
    const cursor = data.projects[projectID]?.cursor ?? null;
    if (cursor !== null && session.time.created < cursor) bounds[session.id] = { from: cursor };
  };

  const seenIn = new Map<string, { session: SessionInfo; projectIDs: string[] }>();
  for (const [projectID, sessions] of listed) {
    for (const session of sessions) {
      const seen = seenIn.get(session.id);
      if (!seen) seenIn.set(session.id, { session, projectIDs: [projectID] });
      else if (!seen.projectIDs.includes(projectID)) seen.projectIDs.push(projectID);
    }
  }
  const unclear = new Map<string, string[]>();
  for (const [sessionID, { session, projectIDs }] of seenIn) {
    const [projectID] = projectIDs;
    if (projectIDs.length === 1 && projectID) place(session, projectID);
    else unclear.set(sessionID, projectIDs);
  }
  for (const [sessionID, owner] of Object.entries(owners)) {
    if (!seenIn.has(sessionID) && (listed.has(owner) || !knownProjects.has(owner))) unclear.set(sessionID, []);
  }

  for (const [sessionID, projectIDs] of unclear) {
    const owner = owners[sessionID];
    const involved = owner ? [owner, ...projectIDs] : projectIDs;
    try {
      const session = await opencode.session.get({ sessionID }, { signal });
      if (knownProjects.has(session.projectID)) place(session, session.projectID);
      else for (const projectID of involved) blocked.add(projectID);
    } catch (cause) {
      if (isSessionNotFound(cause)) {
        delete owners[sessionID];
        continue;
      }
      failures.push(cause instanceof Error ? cause : new Error(String(cause)));
      for (const projectID of involved) blocked.add(projectID);
    }
  }

  for (const [sessionID, { from, through }] of Object.entries(bounds)) {
    const owner = owners[sessionID];
    const isRead = through !== undefined && owner && (data.projects[owner]?.read?.to ?? -Infinity) >= through;
    if (!owner || (isRead && from === undefined)) delete bounds[sessionID];
    else if (isRead) bounds[sessionID] = { from };
  }
  return { owners, bounds, moves, blocked, failures };
};
