import { describeItem, publicWaitItems } from '../dispatch-results/bound-wait.js';
import type { WaitNote } from '../dispatch-results/report.js';
import type { DispatchEntry } from '../dispatch-results/runtime.js';
import { currentWait, firstEstimate } from '../dispatch-results/status-delivery.js';
import type { poolStatus } from '../pools/status.js';
import { isString } from '../shared/guards.js';
import type { createDirections } from './directions.js';
import type { LeadJournal } from './journal.js';
import type { LeadDigest } from './metadata.js';
import { evidenceSchema } from './overview.js';
import type { createRoster } from './roster.js';

const TEXT_SHOWN = 240;
const WAITING_TASKS_SHOWN = 20;
const MINUTE_MS = 60_000;

type PoolStatus = ReturnType<typeof poolStatus>;
type Waiting = NonNullable<DispatchEntry['waiting']>;
type Usage = { tokens?: number | undefined; cost?: number | undefined };
type MemberState = 'blocked' | 'working' | 'waiting' | 'done' | 'failed' | 'needs-decision' | 'unknown' | 'idle';
interface Placement { state: MemberState; stateSince: number | null }

export interface TeamStatusSources {
  readWaits: () => Promise<readonly DispatchEntry[]>;
  readPoolStatus: (owner: string) => readonly PoolStatus[];
}
export interface ObservedTeam {
  live: ReadonlyMap<string, number>;
  held: ReadonlySet<string>;
  known: ReadonlySet<string>;
  reports: ReadonlyMap<string, { state: string; at: number; text: string; wait?: WaitNote | undefined }>;
}
interface Options extends TeamStatusSources {
  journal: LeadJournal;
  directions: Pick<ReturnType<typeof createDirections>, 'inventory' | 'loadRemote' | 'read'>;
  roster: Pick<ReturnType<typeof createRoster>, 'live' | 'known' | 'hasSnapshot'>;
  steps: ReadonlyMap<string, number>;
  isHeld: (key: string) => boolean;
  complete: () => boolean;
}

const REPORTED = new Map<string, MemberState>([
  ['done', 'done'], ['failed', 'failed'], ['cancelled', 'failed'], ['error', 'failed'], ['needs-decision', 'needs-decision'],
]);

const shorten = (value: string) => {
  const line = value.replace(/\s+/g, ' ').trim();
  return line.length > TEXT_SHOWN ? `${line.slice(0, TEXT_SHOWN - 1)}…` : line;
};
const sum = (entries: readonly Usage[], field: keyof Usage) => {
  const known = entries.flatMap((entry) => entry[field] ?? []);
  return entries.length && !known.length ? null : known.reduce((total, value) => total + value, 0);
};
const missing = (entries: readonly Usage[], field: keyof Usage) => entries.filter((entry) => entry[field] === undefined).length;

const standing = ({ waiting, held, watching }: DispatchEntry) => Boolean(held || watching
  || (waiting && !waiting.escalated && (waiting.on?.length ? waiting.on.some((item) => !item.ended) : !waiting.checkIns)));

const waitOf = (wait: Pick<Waiting, 'since' | 'minutes' | 'first' | 'reports' | 'waitingFor' | 'on'>, now: number) => ({
  for: shorten(wait.waitingFor), since: wait.since, ageMinutes: Math.max(0, Math.floor((now - wait.since) / MINUTE_MS)),
  firstEstimate: firstEstimate(wait) ?? null, estimate: wait.minutes ?? null, reports: wait.reports ?? 1,
  on: publicWaitItems(wait.on ?? []),
  lastOutputAt: (wait.on ?? []).reduce<number | null>((latest, item) =>
    item.lastOutputAt !== undefined && (latest === null || latest < item.lastOutputAt) ? item.lastOutputAt : latest, null),
  running: (wait.on ?? []).filter((item) => !item.ended).map(describeItem),
});
const waitWithoutEstimate = (since: number | null, now: number) => ({
  for: null, since, ageMinutes: since === null ? null : Math.max(0, Math.floor((now - since) / MINUTE_MS)),
  firstEstimate: null, estimate: null, reports: null, running: [], on: [], lastOutputAt: null,
});

const poolRow = (pool: PoolStatus) => {
  const waiting = pool.tasks.flatMap(({ key, waitingFor }) => (waitingFor?.length ? [{ key, reasons: waitingFor }] : []));
  return {
    squadId: pool.squadId, goal: shorten(pool.goal), state: pool.state, total: pool.total, done: pool.done,
    running: pool.running, blocked: pool.blocked, queued: pool.queued, limit: pool.limit,
    claimable: pool.claimable, oldestQueuedAt: pool.oldestQueuedAt ?? null,
    tokens: pool.tokens, cost: pool.cost, spendMissing: pool.spendMissing,
    waiting: waiting.slice(0, WAITING_TASKS_SHOWN), waitingOmitted: Math.max(0, waiting.length - WAITING_TASKS_SHOWN),
  };
};

export const createTeamStatus = ({ journal, directions, roster, steps, isHeld, complete, readWaits, readPoolStatus }: Options) => {
  const latestReports = (owner: string, sessions: string[]) => {
    const rows = journal.database().all(`SELECT MAX(sequence),body FROM lead_facts
      WHERE owner=? AND json_extract(body,'$.source')='session' AND json_extract(body,'$.sessionId') IN (SELECT value FROM json_each(?))
      GROUP BY json_extract(body,'$.sessionId'),json_extract(body,'$.machineId')`, [owner, JSON.stringify(sessions)]);
    return new Map(rows.flatMap(({ body }) => {
      const report = evidenceSchema.parse(JSON.parse(String(body)));
      return report.sessionId ? [[report.machineId ? `${report.machineId}:${report.sessionId}` : report.sessionId, report] as const] : [];
    }));
  };
  const latestAssignments = (owner: string, members: string[]) => new Map(journal.database()
    .all(`SELECT member,id,direction,sent,COUNT(*) OVER (PARTITION BY member) AS total FROM lead_assignments
      WHERE owner=? AND member IN (SELECT value FROM json_each(?)) ORDER BY sent,rowid`, [owner, JSON.stringify(members)])
    .map(({ member, id, direction, sent, total }) => [String(member),
      { id: String(id), direction: isString(direction) ? direction : null, sent: Number(sent), total: Number(total) }]));

  return async (owner: string, digest?: LeadDigest, observed?: ObservedTeam, fullReports = false) => {
    const [dispatched] = await Promise.all([readWaits(), directions.loadRemote()]);
    const now = Date.now();
    const { workers, members: direct, lead, descend, deliveryProblems } = directions.inventory(owner);
    const live = observed?.live ?? roster.live(owner);
    const known = (key: string) => (observed ? observed.known.has(key) : roster.known(key));
    const reports: ObservedTeam['reports'] = observed?.reports ?? latestReports(owner, [...direct.keys()].flatMap((key) => workers.get(key)?.sessionId ?? []));
    const assignments = latestAssignments(owner, [...direct.keys()]);
    const tracks = [...directions.read(owner, digest).values()];
    const waits = new Map(dispatched
      .filter((entry) => !entry.remoteOwner && entry.parentSessionId === owner && (currentWait(entry) || entry.held || entry.watching))
      .map((entry) => [entry.sessionId, entry]));
    for (const entry of dispatched) {
      if (entry.deliveryProblem && !entry.remoteOwner && entry.parentSessionId === owner) deliveryProblems.set(entry.sessionId, entry.dispatchedAt);
    }
    const prompts = new Map<string, number>();
    const stalls = new Map(dispatched.flatMap(e => e.parentSessionId === owner && !e.remoteOwner && e.provider?.stall
      ? [[e.sessionId, e.provider.stall] as const] : []));
    if (observed) for (const { remoteOwner, parentSessionId, sessionId, dispatchedAt, promptedAt = 0 } of dispatched) {
      if (!remoteOwner && parentSessionId === owner) prompts.set(sessionId, Math.max(prompts.get(sessionId) ?? 0, dispatchedAt, promptedAt));
    }

    const members = [...direct].flatMap(([key, title]) => {
      const worker = workers.get(key);
      if (!worker) return [];
      const missing = deliveryProblems.get(key);
      const report = missing === undefined ? reports.get(key) : { state: 'failed', at: missing, text: 'Result delivery failed to register. Retrying automatically.' };
      const assignment = assignments.get(key);
      const assignedAt = assignment?.sent ?? prompts.get(key) ?? null;
      const current = report && report.at >= (assignedAt ?? 0) ? report : undefined;
      const entry = waits.get(key);
      const noted = worker.machine !== null && current?.state === 'waiting' ? current : undefined;
      const measured = (entry && currentWait(entry)) ?? noted?.wait;
      const stands = entry ? standing(entry) : Boolean(noted && !noted.wait?.escalated);
      const below = [...descend([key])].filter((child) => child !== key);
      const branch = below.flatMap((child) => workers.get(child) ?? []);
      const active = below.filter((child) => live.has(child)).length;
      const reported = current && REPORTED.get(current.state);
      const wait = measured ? waitOf(measured, now) : entry || noted ? waitWithoutEstimate(entry?.held?.since ?? null, now) : undefined;

      const placed = (): Placement => {
        if (missing !== undefined) return { state: 'failed', stateSince: missing };
        if (isHeld(key) || observed?.held.has(key) || entry?.waiting?.blocked) return { state: 'blocked', stateSince: null };
        const since = live.get(key);
        if (since !== undefined) return { state: 'working', stateSince: since };
        if (stands) return { state: 'waiting', stateSince: wait?.since ?? noted?.at ?? null };
        if (reported) return { state: reported, stateSince: current.at };
        if (!known(key)) return { state: 'unknown', stateSince: null };
        const job = live.get(`job:${key}`);
        if (job !== undefined || active) return { state: 'waiting', stateSince: job ?? null };
        return { state: 'idle', stateSince: worker.idle || report?.at || null };
      };
      const { state, stateSince } = placed();
      return [{
        sessionId: worker.sessionId, title: worker.title ?? title, machine: worker.machine, model: worker.model ?? null,
        ...(key !== worker.sessionId && { machineId: key.slice(0, -worker.sessionId.length - 1) }),
        state, stateSince,
        ...(stalls.has(key) && { providerStall: stalls.get(key) }),
        lastProgressAt: steps.get(key) ?? (Math.max(worker.idle ?? 0, report?.at ?? 0) || null),
        lastReport: report ? { state: report.state, at: report.at, summary: fullReports ? report.text : shorten(report.text) } : null,
        wait, idle: state === 'idle',
        assignmentId: assignment?.id ?? null, assignedAt, assignments: assignment?.total ?? (assignedAt === null ? 0 : 1),
        trackId: assignment ? assignment.direction ?? tracks.find(({ assignmentIds }) => assignmentIds?.includes(assignment.id))?.id ?? null : null,
        tokens: worker.tokens ?? null, cost: worker.cost ?? null,
        subtree: { agents: branch.length, active, tokens: sum(branch, 'tokens'), cost: sum(branch, 'cost') },
      }];
    });

    const everyone = [...workers.values()];
    const count = (state: MemberState) => members.filter((member) => member.state === state).length;
    return {
      at: now, complete: complete() && (observed !== undefined || roster.hasSnapshot()),
      totals: {
        members: members.length, working: count('working'), waiting: count('waiting'), idle: count('idle'),
        needsDecision: count('needs-decision'),
        blocked: count('blocked'), done: count('done'), failed: count('failed'), unknown: count('unknown'),
        tokens: sum(everyone, 'tokens'), cost: sum(everyone, 'cost'),
        missingTokens: missing(everyone, 'tokens'), missingCost: missing(everyone, 'cost'),
        lead: { tokens: lead?.tokens ?? null, cost: lead?.cost ?? null },
      },
      members, squads: readPoolStatus(owner).map(poolRow),
    };
  };
};
