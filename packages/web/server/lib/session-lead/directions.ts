import { z } from 'zod';
import { assignmentHistory } from './assignments.js';
import type { trackBackground } from './background.js';
import { trackSchema, type LeadDigest, type TrackChange, type DigestChanges } from './metadata.js';
import { evidenceSchema, type LeadPool } from './overview.js';
import type { LeadJournal } from './journal.js';
import type { IndexedSession } from '../session-index/index.js';
import type { Delegations } from '../nodes/delegations.js';

const direction = trackSchema.extend({
  closedAt: z.number().nullable(), updatedAt: z.number(), results: z.array(z.string()),
  sessionIds: z.array(z.string()), poolIds: z.array(z.string()),
});
type Direction = z.infer<typeof direction>;
type Worker = {
  born?: number | null | undefined; idle?: number | undefined;
  sessionId: string; title: string | null; machine: string | null; parent: string;
  pool: string | null; tokens?: number | undefined; cost?: number | undefined;
  cacheReadTokens?: number | undefined;
  settled?: boolean;
};
const worker = z.object({
  born: z.number().nullable(),
  member: z.string(), sessionId: z.string(), title: z.string().nullable(), machine: z.string().nullable(),
  parent: z.string(), pool: z.string().nullable(),
  settled: z.number().transform(Boolean), tokens: z.number().nullable().transform((n) => n ?? undefined),
  cost: z.number().nullable().transform((n) => n ?? undefined),
});
const unique = (values: string[]) => [...new Set(values)];
const links = (track: TrackChange) => [
  ...('sessionId' in track && track.sessionId ? [track.sessionId] : []), ...track.sessionIds ?? [],
];
const merge = (old: Direction | undefined, track: TrackChange, at: number): Direction => ({
  id: track.id, title: 'title' in track ? track.title : old?.title ?? '',
  goal: track.goal ?? old?.goal, line: track.line ?? old?.line ?? '',
  closedAt: 'close' in track ? at : null, updatedAt: at,
  results: unique([...(old?.results ?? []), ...track.results ?? []]),
  assignmentIds: unique([...(old?.assignmentIds ?? []), ...track.assignmentIds ?? []]),
  reportIds: unique([...(old?.reportIds ?? []), ...track.reportIds ?? []]),
  sessionIds: unique([...(old?.sessionIds ?? []), ...links(track)]),
  poolIds: unique([...(old?.poolIds ?? []), ...track.poolIds ?? []]),
});
interface Options {
  journal: LeadJournal;
  entries: (owner: string) => Iterable<IndexedSession>;
  complete: () => boolean;
  listPools: (owner: string) => readonly LeadPool[];
  createError: (message: string, status: number) => Error;
}
export function createDirections({ journal, entries, complete, listPools, createError }: Options) {
  const db = journal.database;
  let delegated: Delegations['team'] = () => [];
  const observeDelegations = (read: Delegations['team']) => { delegated = read; };
  const read = (owner: string, digest?: LeadDigest) => {
    const records = new Map<string, Direction>();
    for (const row of db().all('SELECT body FROM lead_directions WHERE owner=?', [owner])) {
      const item = direction.parse(JSON.parse(z.string().parse(row.body)));
      records.set(item.id, item);
    }
    if (digest) for (const track of digest.tracks) {
      const previous = records.get(track.id);
      if (!previous || previous.updatedAt < digest.updatedAt) records.set(track.id, merge(previous, track, digest.updatedAt));
    }
    return records;
  };
  const save = (owner: string, previous: LeadDigest | undefined, changes: TrackChange[], at: number) => {
    if (!changes.length) return;
    db().transaction(() => {
      const records = read(owner, previous);
      for (const track of changes) {
        const item = merge(records.get(track.id), track, at);
        db().run(`INSERT INTO lead_directions VALUES(?,?,?) ON CONFLICT(owner,id) DO UPDATE SET body=excluded.body
          WHERE json_extract(lead_directions.body,'$.updatedAt')<=json_extract(excluded.body,'$.updatedAt')`,
        [owner, track.id, JSON.stringify(item)]);
      }
    });
  };
  const inventory = (owner: string) => {
    const children = new Map<string, string[]>();
    const all = new Map<string, Worker>();
    const attach = (key: string, entry: Worker) => {
      if (all.has(key) || key === owner) return;
      all.set(key, entry);
      const list = children.get(entry.parent) ?? [];
      list.push(key);
      children.set(entry.parent, list);
    };
    let lead: IndexedSession | undefined;
    for (const entry of entries(owner)) {
      if (entry.id === owner) lead = entry;
      if (entry.parentID) attach(entry.id, {
        born: entry.created, idle: entry.idle,
        sessionId: entry.id, title: entry.title || null, machine: null, parent: entry.parentID,
        pool: entry.poolId ?? null, tokens: entry.tokens, cacheReadTokens: entry.cacheReadTokens, cost: entry.cost, settled: Boolean(entry.archived),
      });
    }
    for (const row of db().all('SELECT member,session AS sessionId,parent,machine,title,pool,settled,tokens,cost,born FROM lead_workers WHERE owner=?', [owner])) {
      const member = worker.parse(row);
      attach(member.member, member);
    }
    for (const entry of delegated()) {
      if (entry.parentSessionId !== owner && !all.has(entry.parentSessionId)) continue;
      const key = `${entry.nodeId}:${entry.sessionId}`;
      const previous = all.get(key);
      if (previous && entry.closedAt) previous.settled = true;
      attach(key, { sessionId: entry.sessionId, parent: entry.parentSessionId, pool: null, title: entry.title ?? null,
        machine: entry.nodeId, settled: entry.closedAt !== null });
    }
    const descend = (roots: Iterable<string>) => {
      const ids = new Set(roots);
      for (const key of ids) for (const child of children.get(key) ?? []) ids.add(child);
      return ids;
    };
    const team = descend(children.get(owner) ?? []);
    const workers = new Map<string, Worker>();
    for (const key of team) {
      const entry = all.get(key);
      if (entry) workers.set(key, entry);
    }
    return { workers, lead, descend };
  };
  const validate = (owner: string, digest: LeadDigest | undefined, changes: DigestChanges) => {
    const ids = new Set([...read(owner, digest).keys(), ...changes.tracks.map((track) => track.id)]);
    for (const q of changes.questions) {
      if ('directionId' in q && q.directionId && !ids.has(q.directionId)) throw createError('Use a track id from this lead', 409);
    }
    const sessions = changes.tracks.flatMap(links);
    for (const track of changes.tracks) {
      for (const id of track.assignmentIds ?? []) {
        if (!db().get('SELECT 1 FROM lead_assignments WHERE owner=? AND id=?', [owner, id])) throw createError('Use an assignmentId returned to this lead', 409);
      }
      for (const id of track.reportIds ?? []) {
        if (!db().get(`SELECT 1 FROM lead_facts WHERE owner=? AND id=? AND json_extract(body,'$.source')='session'`, [owner, id])) throw createError('Use a report id from this lead', 409);
      }
    }
    if (sessions.length) {
      const owned = new Set([...inventory(owner).workers.values()].map((entry) => entry.sessionId));
      if (sessions.some((id) => !owned.has(id))) throw createError('Link only descendants of this lead. Check session.list and retry.', 409);
    }
    const pools = changes.tracks.flatMap((track) => track.poolIds ?? []);
    if (pools.length) {
      const owned = new Set(listPools(owner).map((pool) => pool.poolId));
      if (pools.some((id) => !owned.has(id))) throw createError('Link only pools owned by this lead', 409);
    }
  };
  const project = (owner: string, digest: LeadDigest | undefined, pools: LeadPool[], elapsed: number, live: ReadonlyMap<string, number>, known: (key: string) => boolean,
    continuing?: ReadonlyMap<string, string>, background?: ReturnType<typeof trackBackground>) => {
    const { workers, lead, descend } = inventory(owner);
    const intervals = db().all('SELECT member,started,ended FROM lead_intervals WHERE owner=? ORDER BY started', [owner])
      .map((row) => ({ member: String(row.member), started: Number(row.started), ended: Number(row.ended) }));
    const now = Date.now();
    for (const [member, started] of live) intervals.push({ member, started, ended: now });
    const timed = new Set(intervals.map(({ member }) => member.replace(/^job:/, '')));
    intervals.sort((a, b) => a.started - b.started);
    const history = assignmentHistory(journal, owner, workers, intervals, live, now, continuing);
    const scope = (keys: Set<string>, item?: Direction, work?: ReturnType<typeof history>) => {
      const times = work?.times ?? intervals;
      const observed = work ? new Set(times.map(({ member }) => member.replace(/^job:/, ''))) : timed;
      const members = [...keys].flatMap((key) => workers.get(key) ?? []);
      const linked = item ? pools.filter((pool) => item.poolIds.includes(pool.poolId)) : pools;
      const indexIncomplete = !complete();
      const missingLinks = item ? item.poolIds.length - linked.length
        + item.sessionIds.filter((id) => !members.some((entry) => entry.sessionId === id)).length : 0;
      const incomplete = indexIncomplete || !lead || missingLinks > 0 || Boolean(item && !keys.size && !linked.length);
      const active = new Set<string>();
      if (item?.closedAt == null) for (const key of keys) {
        if (work?.scoped.has(key) ? work.active.has(key) : live.has(key)) active.add(key);
      }
      const unknown = item?.closedAt != null ? [] : [...keys].filter((key) => (!work?.scoped.has(key) || work.unsettled.has(key))
        && !live.has(key) && !workers.get(key)?.settled && !known(key));
      const unresolved = unknown.length;
      const totals = work ? [...keys].map((key) => work.scoped.get(key) ?? workers.get(key)) : lead ? [lead, ...members] : members;
      const sum = (field: 'tokens' | 'cost' | 'cacheReadTokens') => {
        const known = totals.flatMap((entry) => entry?.[field] ?? []);
        const missing = totals.length - known.length + (work ? [...work.missing].filter(([key, gaps]) =>
          gaps.has(field) && work.scoped.get(key)?.[field] !== undefined).length : 0);
        return {
          value: known.length ? known.reduce((a, b) => a + b, 0) : null,
          missing,
          coverage: !known.length ? 'unknown' : incomplete || missing ? 'partial' : 'complete',
        };
      };
      const tokens = sum('tokens');
      const cost = sum('cost');
      let activeMs = item ? 0 : elapsed;
      let end = 0;
      if (item) for (const interval of times) {
        if (!keys.has(interval.member.replace(/^job:/, '')) && !item.poolIds.some((id) => interval.member === `pool:${id}`)) continue;
        const until = Math.min(interval.ended, item.closedAt ?? now);
        activeMs += Math.max(0, until - Math.max(interval.started, end));
        end = Math.max(end, until);
      }
      const coverage = incomplete ? keys.size ? 'partial' : 'unknown' : 'complete';
      const missingTime = [...keys].filter((key) => !observed.has(key) && workers.get(key)?.tokens !== 0).length
        + Number(!item && lead !== undefined && !timed.has(owner) && lead.tokens !== 0);
      const cache = sum('cacheReadTokens');
      const stats = {
        agents: keys.size, activeAgents: active.size, activeMs, tokens: tokens.value, cost: cost.value,
        gaps: {
          indexIncomplete, leadMissing: !lead, missingLinks, unknownActive: unresolved,
          unknownRemoteActive: unknown.filter((key) => key.includes(':')).length,
          missingTime, missingTokens: tokens.missing, missingCost: cost.missing, usageSessions: totals.length,
          cacheReadTokens: cache.value, missingCacheRead: cache.missing, zeroCostSessions: totals.filter((entry) => entry?.cost === 0).length,
        },
        coverage: { agents: coverage, activeAgents: item?.closedAt != null ? 'complete' : unresolved ? unresolved === keys.size ? 'unknown' : 'partial' : coverage,
          activeMs: incomplete || unresolved || missingTime ? activeMs ? 'partial' : 'unknown' : 'complete', tokens: tokens.coverage, cost: cost.coverage },
      };
      const direct = item ? [...workers].filter(([, entry]) => item.sessionIds.includes(entry.sessionId)).map(([key]) => key) : [];
      const ordered = new Set(item ? [...active, ...keys, ...direct] : []);
      const sessions = [...ordered].flatMap((key) => {
        const member = workers.get(key);
        if (!member) return [];
        const { sessionId, title, machine } = member;
        const machineId = key === sessionId ? null : key.slice(0, -sessionId.length - 1);
        const wait = work?.waits.get(key);
        const remoteWait = machineId && wait
          ? wait.children.some((child) => live.has(child)) ? 'subagent' : background?.remoteWait(new Set([key, ...wait.children]), wait.since)
          : undefined;
        return [{ sessionId, title, machine, machineId, active: active.has(key), remoteWait,
          wait: wait && !machineId ? { since: wait.since, children: wait.children.filter((child) => !child.includes(':')) } : undefined }];
      });
      return { stats, pools: linked, sessions };
    };
    const directions = [...read(owner, digest).values()].map((item) => {
      const roots = [...workers].filter(([, entry]) => entry.pool && item.poolIds.includes(entry.pool)).map(([key]) => key);
      const poolKeys = descend(roots);
      const work = history(item, poolKeys);
      const details = scope(new Set([...poolKeys, ...work.scoped.keys()]), item, work);
      const evidence = db().all(`SELECT body FROM lead_facts WHERE owner=? AND
        (id IN (SELECT value FROM json_each(?))
        OR COALESCE(json_extract(body,'$.machineId')||':','')||json_extract(body,'$.sessionId')||'/'||json_extract(body,'$.assignment.id') IN (SELECT value FROM json_each(?))
        OR COALESCE(json_extract(body,'$.machineId')||':','')||json_extract(body,'$.sessionId') IN (SELECT value FROM json_each(?))
        OR json_extract(body,'$.poolId') IN (SELECT value FROM json_each(?)))
        ORDER BY sequence DESC LIMIT 40`, [owner, JSON.stringify(item.reportIds ?? []), JSON.stringify(work.reports), JSON.stringify([...poolKeys]), JSON.stringify(item.poolIds)])
        .map((row) => evidenceSchema.parse(JSON.parse(String(row.body))));
      return {
        id: item.id, title: item.title, goal: item.goal ?? null, line: item.line,
        state: item.closedAt === null ? 'active' : 'closed', closedAt: item.closedAt, updatedAt: item.updatedAt,
        results: item.results, ...details, decisions: journal.page(owner, undefined, false, item.id).decisions, evidence,
      };
    }).sort((a, b) => Number(a.closedAt !== null) - Number(b.closedAt !== null) || b.updatedAt - a.updatedAt);
    return { directions, stats: scope(new Set(workers.keys())).stats };
  };
  return { read, save, validate, project, observeDelegations };
}
