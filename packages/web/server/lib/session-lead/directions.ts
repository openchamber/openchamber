import { z } from 'zod';
import { assignmentHistory } from './assignments.js';
import type { trackBackground } from './background.js';
import { trackSchema, type LeadDigest, type TrackChange, type DigestChanges } from './metadata.js';
import { evidenceSchema, type LeadPool } from './overview.js';
import type { AgentStanding } from '../dispatch-results/team-standing.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import { directionEvidence } from './direction-evidence.js';
import { directionDependencies, intervalIndex } from './projection-history.js';
import type { LeadJournal } from './journal.js';
import type { IndexedSession, SessionIndexChange } from '../session-index/index.js';
import type { Delegations } from '../nodes/delegations.js';

const direction = trackSchema.extend({
  closedAt: z.number().nullable(), updatedAt: z.number(), results: z.array(z.string()),
  sessionIds: z.array(z.string()), poolIds: z.array(z.string()),
});
type Direction = z.infer<typeof direction>;
interface Stats {
  agents: number; activeAgents: number; activeMs: number; tokens: number | null; cost: number | null;
  gaps: {
    indexIncomplete: boolean; leadMissing: boolean; missingLinks: number; unknownActive: number;
    unknownRemoteActive: number; missingTime: number; missingTokens: number; missingCost: number; usageSessions: number;
    cacheReadTokens: number | null; missingCacheRead: number; zeroCostSessions: number;
  };
  coverage: { agents: string; activeAgents: string; activeMs: string; tokens: string; cost: string };
}
interface CompactRow {
  poolIds: string[];
  id: string; title: string; goal: string | null; line: string; state: string; closedAt: number | null;
  updatedAt: number; results: string[]; stats: Stats;
  sessions: { sessionId: string; title: string | null; machineId: string | null }[];
}
type Worker = {
  born?: number | null | undefined; idle?: number | undefined;
  sessionId: string; title: string | null; machine: string | null; parent: string;
  pool: string | null; tokens?: number | undefined; cost?: number | undefined;
  cacheReadTokens?: number | undefined;
  model?: string | undefined;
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
  const empty: ReturnType<Delegations['team']> = [];
  let delegated: Delegations['team'] = () => empty;
  let loadDelegations: Delegations['load'] | undefined;
  const observeDelegations = (read: Delegations['team'], load?: Delegations['load']) => {
    delegated = read;
    loadDelegations = load;
  };
  const loadRemote = async () => { await loadDelegations?.(); };
  const remoteTeam = async (owner: string, isBusy: (key: string) => boolean): Promise<AgentStanding[] | null> => {
    if (!loadDelegations) return null;
    await loadDelegations();
    return delegated().flatMap(({ parentSessionId, nodeId, sessionId, closedAt, returnResult, createdAt }): AgentStanding[] => {
      if (parentSessionId !== owner || closedAt !== null || returnResult === false) return [];
      const member = `${nodeId}:${sessionId}`;
      const row = db().get(`SELECT body FROM lead_facts
        WHERE owner=? AND json_extract(body,'$.sessionId')=? AND json_extract(body,'$.machineId')=? ORDER BY sequence DESC LIMIT 1`, [owner, sessionId, nodeId]);
      const report = row ? evidenceSchema.parse(JSON.parse(String(row.body))) : null;
      const sent = db().get('SELECT MAX(sent) AS sent FROM lead_assignments WHERE owner=? AND member=?', [owner, member])?.sent;
      const agent = { sessionId, machine: report?.machine ?? nodeId };
      if (isBusy(member) || !report || report.at <= Number(sent ?? Date.parse(createdAt))) return [{ ...agent, state: 'working' }];
      return [report.state === 'waiting' ? { ...agent, state: 'waiting', wait: report.wait } : { ...agent, state: 'stopped' }];
    });
  };
  const recordsFor = (owner: string, digest?: LeadDigest) => {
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
      const records = recordsFor(owner, previous);
      for (const track of changes) {
        const item = merge(records.get(track.id), track, at);
        db().run(`INSERT INTO lead_directions VALUES(?,?,?) ON CONFLICT(owner,id) DO UPDATE SET body=excluded.body
          WHERE json_extract(lead_directions.body,'$.updatedAt')<=json_extract(excluded.body,'$.updatedAt')`,
        [owner, track.id, JSON.stringify(item)]);
      }
    });
    reset(owner);
  };
  const inventory = (owner: string) => {
    const children = new Map<string, string[]>();
    const closedDelegations = new Set<string>();
    const deliveryProblems = new Map<string, number>();
    const all = new Map<string, Worker>();
    const members = new Map<string, string | null>();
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
      if (entry.parentID === owner && entry.kind === OPERATOR_CHILD_KIND && !entry.archived) members.set(entry.id, entry.title || null);
      if (entry.parentID) attach(entry.id, {
        born: entry.created, idle: entry.idle,
        sessionId: entry.id, title: entry.title || null, machine: null, parent: entry.parentID,
        pool: entry.poolId ?? null, tokens: entry.tokens, cacheReadTokens: entry.cacheReadTokens, cost: entry.cost, model: entry.model, settled: Boolean(entry.archived),
      });
    }
    for (const row of db().all('SELECT member,session AS sessionId,parent,machine,title,pool,settled,tokens,cost,born FROM lead_workers WHERE owner=?', [owner])) {
      const member = worker.parse(row);
      attach(member.member, member);
    }
    for (const entry of delegated()) {
      if (entry.parentSessionId !== owner && !all.has(entry.parentSessionId)) continue;
      const key = `${entry.nodeId}:${entry.sessionId}`;
      if (entry.parentSessionId === owner && entry.deliveryProblemAt !== undefined) deliveryProblems.set(key, entry.deliveryProblemAt);
      const previous = all.get(key);
      if (entry.closedAt) closedDelegations.add(key);
      else if (entry.parentSessionId === owner) members.set(key, entry.title ?? null);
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
    return { workers, members, lead, descend, closedDelegations, deliveryProblems };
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
      if (pools.some((id) => !owned.has(id))) throw createError('Link only squads owned by this lead', 409);
    }
  };
  const prepare = (owner: string, digest: LeadDigest | undefined) => {
    const { workers, lead, descend, closedDelegations } = inventory(owner);
    const records = recordsFor(owner, digest);
    const ordered = [...records.values()].sort((a,b) => Number(a.closedAt !== null) - Number(b.closedAt !== null) || b.updatedAt - a.updatedAt);
    const intervals = intervalIndex(journal, owner);
    const history = assignmentHistory(journal, owner, workers);
    const dependencies = directionDependencies();
    const activityLinks = directionDependencies();
    const promptLinks = directionDependencies();
    const changed = new Set<string>();
    const dirty = new Set<string>();
    const positions = new Map<string, number>();
    const sessions = new Map<string, string[]>();
    const roots = new Map<string, string[]>();
    for (const [key, entry] of workers) {
      positions.set(key, positions.size);
      const members = sessions.get(entry.sessionId) ?? [];
      members.push(key);
      sessions.set(entry.sessionId, members);
      if (!entry.pool) continue;
      const pool = roots.get(entry.pool) ?? [];
      pool.push(key);
      roots.set(entry.pool, pool);
    }
    const membership = new Map(ordered.map(item => {
      const order = (a: string, b: string) => (positions.get(a) ?? 0) - (positions.get(b) ?? 0);
      const pools = descend(item.poolIds.flatMap(id => roots.get(id) ?? []).sort(order));
      const direct = item.sessionIds.flatMap(id => sessions.get(id) ?? []).sort(order);
      dependencies.track(item.id, [...pools, ...direct]);
      promptLinks.track(item.id, item.assignmentIds ?? []);
      activityLinks.track(item.id, [...pools, ...item.poolIds.map(id => `pool:${id}`)]);
      return [item.id, { pools, direct }];
    }));
    const offsets = new Map(ordered.map((item, index) => [item.id, index]));
    return { workers, lead, ordered, records, membership, intervals, history, dependencies, activityLinks, dirty, changed, offsets, closedDelegations,
      ticking: new Map<string, { at: number; advances: boolean; expires: number }>(),
      remote: new Set<string>(), promptLinks, reports: new Set<string>(), prompts: new Map<string, string>(), superseded: new Set<string>(),
      usageDirty: true, unknown: new Set<string>(), untimed: new Set<string>(), active: new Set<string>() };
  };
  type Prepared = ReturnType<typeof prepare>;
  const updateActivity = (previous: Stats, state: Prepared, live: ReadonlyMap<string, number>, known: (key: string) => boolean,
    timed: { has: (key: string) => boolean }, elapsed: number, owner: string): Stats => {
    const { unknown, untimed, active, workers } = state;
    for (const member of state.changed) {
      const key = member.replace(/^job:/, '');
      if (timed.has(key)) untimed.delete(key);
      else if ((key === owner ? state.lead : workers.get(key))?.tokens !== 0 && (workers.has(key) || (key === owner && state.lead))) untimed.add(key);
      if (!workers.has(key)) continue;
      if (live.has(key)) active.add(key);
      else active.delete(key);
      if (!live.has(key) && !workers.get(key)?.settled && !known(key)) unknown.add(key);
      else unknown.delete(key);
    }
    const gaps = { ...previous.gaps, missingTime: untimed.size, unknownActive: unknown.size,
      unknownRemoteActive: [...unknown].filter(key => key.includes(':')).length };
    const coverage = { ...previous.coverage };
    coverage.activeAgents = unknown.size ? unknown.size === workers.size ? 'unknown' : 'partial' : coverage.agents;
    coverage.activeMs = gaps.indexIncomplete || gaps.leadMissing || unknown.size || untimed.size ? elapsed ? 'partial' : 'unknown' : 'complete';
    return { ...previous, activeAgents: active.size, activeMs: elapsed, gaps, coverage };
  };
  type Mode = { compact: boolean; directionId?: string | undefined };
  const renderPage = (owner: string, state: Prepared, pools: LeadPool[], elapsed: number, live: ReadonlyMap<string, number>, known: (key: string) => boolean,
    continuing: ReadonlyMap<string, string> | undefined, background: ReturnType<typeof trackBackground> | undefined, mode: Mode,
    previous?: { rows: CompactRow[]; aggregate: Stats }) => {
    const { workers, lead, membership, history, dependencies, dirty, changed } = state;
    const now = Date.now();
    for (const member of state.superseded) {
      history.refresh(member);
      dependencies.invalidate(dirty, member);
    }
    state.superseded.clear();
    for (const [id, member] of state.prompts) {
      const added = history.refresh(member, id);
      if (added?.direction) dirty.add(added.direction);
      dependencies.invalidate(dirty, member);
      state.promptLinks.invalidate(dirty, id);
    }
    state.prompts.clear();
    for (const id of state.reports) {
      const prompt = history.report(id);
      if (prompt) state.promptLinks.invalidate(dirty, prompt);
    }
    state.reports.clear();
    for (const key of changed) {
      state.intervals.refresh(key);
      state.activityLinks.invalidate(dirty, key);
    }
    const { timed, intervalsOf } = state.intervals.snapshot(live, now);
    const scope = (keys: Set<string>, item?: Direction, work?: ReturnType<typeof history>) => {
      const times = work?.times ?? [];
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
      const missing = [...keys].filter((key) => !observed.has(key) && workers.get(key)?.tokens !== 0);
      if (!item) {
        state.unknown = new Set(unknown);
        state.active = active;
        state.untimed = new Set(missing);
        if (lead && !timed.has(owner) && lead.tokens !== 0) state.untimed.add(owner);
      }
      const missingTime = missing.length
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
      const direct = item ? membership.get(item.id)?.direct ?? [] : [];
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
    const render = (item: Direction) => {
      const poolKeys = membership.get(item.id)?.pools ?? new Set<string>();
      const work = history(item, poolKeys, intervalsOf, live, now, continuing);
      dependencies.track(item.id, work.scoped.keys());
      state.promptLinks.track(item.id, work.reports.map(report => report.slice(report.lastIndexOf('/') + 1)));
      state.activityLinks.track(item.id, work.sensitive);
      const details = scope(new Set([...poolKeys, ...work.scoped.keys()]), item, work);
      const row = {
        id: item.id, title: item.title, goal: item.goal ?? null, line: item.line,
        state: item.closedAt === null ? 'active' : 'closed', closedAt: item.closedAt, updatedAt: item.updatedAt,
        results: item.results, ...details,
      };
      const remoteWait = [...work.waits.keys()].some(key => key.includes(':'));
      return { row, advances: work.advances, expires: work.expires, remoteWait, selection: { id: item.id, citations: item.reportIds ?? [], reports: work.reports, members: poolKeys, pools: item.poolIds } };
    };
    const compactRow = (item: Direction) => {
      const { row: { pools: _pools, sessions, ...row }, advances, expires } = render(item);
      if (advances || expires < Infinity) state.ticking.set(item.id, { at: now, advances, expires });
      else state.ticking.delete(item.id);
      return { ...row, poolIds: item.poolIds, sessions: sessions.map(({ sessionId, title, machineId }) => ({ sessionId, title, machineId })) };
    };
    const aggregate = previous && !state.usageDirty
      ? updateActivity(previous.aggregate, state, live, known, timed, elapsed, owner)
      : scope(new Set(workers.keys())).stats;
    changed.clear();
    state.usageDirty = false;
    if (mode.compact && !mode.directionId) {
      for (const [id, timer] of state.ticking) if (now >= timer.expires || now < timer.at) dirty.add(id);
      const rows = previous ? dirty.size ? previous.rows.slice() : previous.rows : state.ordered.map(compactRow);
      if (previous) for (const id of dirty) {
        const index = state.offsets.get(id);
        const item = state.records.get(id);
        if (index !== undefined && item) rows[index] = compactRow(item);
      }
      const directions = state.ticking.size ? rows.slice() : rows;
      for (const [id, timer] of state.ticking) {
        const index = state.offsets.get(id);
        if (index === undefined || !timer.advances) continue;
        const row = rows[index];
        if (row) directions[index] = { ...row, stats: { ...row.stats, activeMs: row.stats.activeMs + (now - timer.at) } };
      }
      dirty.clear();
      return { directions, stats: aggregate, memo: { rows, aggregate }, detail: undefined };
    }
    const items = mode.directionId ? [state.records.get(mode.directionId)].filter((item): item is Direction => Boolean(item)) : state.ordered;
    const rows = items.map(render);
    const evidence = directionEvidence(journal, owner, rows.map(({ selection }) => selection));
    const decisions = journal.directionPages(owner, items.map(item => item.id));
    const directions = rows.map(({ row }) => ({ ...row, evidence: evidence.get(row.id) ?? [], decisions: decisions.get(row.id) ?? [] }));
    const first = rows[0];
    const direction = directions[0];
    const detail = mode.directionId && first && direction && !first.remoteWait
      ? { direction, at: now, expires: first.expires, advances: first.advances } : undefined;
    return { directions, stats: aggregate, memo: previous ? { ...previous, aggregate } : undefined, detail };
  };
  const cache = new Map<string, {
    state: Prepared; revision: string; pools: string; lastRead: number; delegated: ReturnType<Delegations['team']>;
    memo: ReturnType<typeof renderPage>['memo'];
    detail?: NonNullable<ReturnType<typeof renderPage>['detail']> & { version: string };
  }>();
  const reset = (owner?: string) => {
    if (owner) cache.delete(owner);
    else cache.clear();
  };
  const revision = (digest?: LeadDigest) => JSON.stringify([digest?.updatedAt, digest?.tracks, complete(), db().get('PRAGMA data_version')?.data_version]);
  const read = (owner: string, digest?: LeadDigest) => {
    const entry = cache.get(owner);
    return entry && entry.revision === revision(digest) ? entry.state.records : recordsFor(owner, digest);
  };
  const activity = (owner: string, member: string) => {
    if (owner) cache.get(owner)?.state.changed.add(member);
    else for (const { state } of cache.values()) if (state.workers.has(member)) state.changed.add(member);
  };
  const member = (owner: string, key: string) => {
    const entry = cache.get(owner);
    if (!entry) return;
    if (entry.state.workers.has(key)) entry.state.remote.add(key);
    else reset(owner);
  };
  const assigned = (owner: string, key: string, id?: string) => {
    const state = cache.get(owner)?.state;
    if (!state) return;
    if (id) state.prompts.set(id, key);
    else state.superseded.add(key);
    if (state.prompts.size + state.superseded.size > 256) reset(owner);
  };
  const reported = (owner: string, id: string) => {
    const state = cache.get(owner)?.state;
    if (!state) return;
    state.reports.add(id);
    if (state.reports.size > 256) reset(owner);
  };
  const updateRemote = (owner: string, state: Prepared) => {
    if (!state.remote.size) return true;
    const rows = db().all(`SELECT member,session AS sessionId,parent,machine,title,pool,settled,tokens,cost,born
      FROM lead_workers WHERE owner=? AND member IN (SELECT value FROM json_each(?))`, [owner, JSON.stringify([...state.remote])]);
    if (rows.length !== state.remote.size) return false;
    for (const row of rows) {
      const next = worker.parse(row);
      if (state.closedDelegations.has(next.member)) next.settled = true;
      const old = state.workers.get(next.member);
      if (!old || old.parent !== next.parent || old.pool !== next.pool || old.born !== next.born) return false;
      state.workers.set(next.member, next);
      state.dependencies.invalidate(state.dirty, next.member);
    }
    state.remote.clear();
    state.usageDirty = true;
    return true;
  };
  const usageChanged = (entry: IndexedSession) => {
    for (const [owner, { state }] of cache) {
      const worker = state.workers.get(entry.id);
      if (owner === entry.id) { state.lead = entry; state.usageDirty = true; }
      else if (!worker) continue;
      else if (worker.born !== entry.created || worker.pool !== (entry.poolId ?? null)) { reset(owner); continue; }
      else {
        if (worker.tokens !== entry.tokens || worker.cacheReadTokens !== entry.cacheReadTokens || worker.cost !== entry.cost) state.usageDirty = true;
        worker.tokens = entry.tokens;
        worker.cacheReadTokens = entry.cacheReadTokens;
        worker.cost = entry.cost;
        worker.idle = entry.idle;
        worker.title = entry.title || null;
        state.dependencies.invalidate(state.dirty, entry.id);
      }
    }
  };
  const inventoryChanged = (change?: SessionIndexChange) => {
    if (!change) return reset();
    const { before, after } = change;
    if (before && after && before.parentID === after.parentID && before.archived === after.archived && before.leadDirectory === after.leadDirectory) {
      if (before.title !== after.title) usageChanged(after);
      return;
    }
    for (const [owner, { state }] of cache) {
      if ([before?.id, after?.id, before?.parentID, after?.parentID].some(key => key && (owner === key || state.workers.has(key)))) reset(owner);
    }
  };
  const project = (owner: string, digest: LeadDigest | undefined, pools: LeadPool[], elapsed: number, live: ReadonlyMap<string, number>, known: (key: string) => boolean,
    continuing?: ReadonlyMap<string, string>, background?: ReturnType<typeof trackBackground>, mode: Mode = { compact: false }) => {
    if (!mode.compact && !mode.directionId) {
      const { directions, stats } = renderPage(owner, prepare(owner, digest), pools, elapsed, live, known, continuing, background, mode);
      return { directions, stats };
    }
    const key = revision(digest);
    const poolKey = JSON.stringify(pools);
    const now = Date.now();
    let entry = cache.get(owner);
    const links = delegated();
    if (!entry || entry.revision !== key || entry.delegated !== links || now - entry.lastRead > 300_000 || !updateRemote(owner, entry.state)) {
      entry = { revision: key, pools: poolKey, delegated: links, state: prepare(owner, digest), memo: undefined, lastRead: now };
    } else if (entry.pools !== poolKey) {
      for (const item of entry.state.ordered) if (item.poolIds.length) entry.state.dirty.add(item.id);
      entry.pools = poolKey;
      delete entry.detail;
    }
    cache.delete(owner);
    const { state } = entry;
    if (state.changed.size || state.prompts.size || state.superseded.size || state.reports.size || state.usageDirty
      || (entry.detail && state.dirty.has(entry.detail.direction.id))) delete entry.detail;
    const version = mode.directionId ? JSON.stringify(db().get(`SELECT
      (SELECT MAX(sequence) FROM lead_facts WHERE owner=?) AS fact,
      (SELECT MAX(sequence) FROM lead_decisions WHERE owner=?) AS decision`, [owner, owner])) : '';
    const last = entry.detail;
    if (last && last.direction.id === mode.directionId && last.version === version && now >= last.at && now < last.expires && entry.memo) {
      cache.set(owner, entry);
      const { direction, advances, at } = last;
      const stats = { ...direction.stats, activeMs: direction.stats.activeMs + (advances ? now - at : 0) };
      return { directions: [{ ...direction, stats }], stats: { ...entry.memo.aggregate, activeMs: elapsed } };
    }
    const { directions, stats, memo, detail } = renderPage(owner, state, pools, elapsed, live, known, continuing, background, mode, entry.memo);
    if (detail && JSON.stringify(detail.direction).length <= 500_000) entry.detail = { ...detail, version };
    entry.memo = memo;
    entry.lastRead = now;
    if (entry.state.workers.size <= 10_000 && entry.state.ordered.length <= 500 && entry.state.history.size() <= 50_000 && entry.state.intervals.size() <= 100_000) {
      cache.set(owner, entry);
      if (cache.size > 4) cache.delete(cache.keys().next().value ?? '');
    }
    return { directions, stats };
  };
  return { read, save, validate, inventory, loadRemote, project, observeDelegations, remoteTeam, reset, activity, member, assigned, reported, inventoryChanged, usageChanged };
}
