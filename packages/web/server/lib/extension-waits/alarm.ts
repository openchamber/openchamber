import { z } from 'zod';
import { shownId, storedId } from '../pools/names.js';
import { taskEnding } from '../pools/task-ending.js';
import type { BoardSources } from '../work-board/board.js';
import type { Team } from '../work-board/session-items.js';
import { squadItems } from '../work-board/squad-items.js';
import { parseJson, sessionIdSchema, type Wait } from './wait-file.js';

const MINUTE = 60_000;
const LIFETIME = 7 * 24 * 60 * MINUTE;
const ANSWER_LIMIT = 4000;
const EXAMPLES = '{session:"ses_…"}, {all:["ses_…","squad_…/key"]}, {any:["ses_…","ses_…"]}, {task:"squad_…/key"}, {squad:"squad_…",afterMinutes:60,endedBelow:10}, {silentMinutes:30}, {waitingMinutes:60}, {at:"ISO date and time with offset"}';

export const ALARM = {
  source: 'alarm', extension: 'OpenChamber', title: 'Alarm',
  description: 'when:{all:["ses_…","squad_…/key"]} wakes once when all listed sessions and tasks finish. An array of conditions wakes on the first match. Expires in 7 days.',
  params: {
    when: { type: 'condition or array', required: true, description: `${EXAMPLES}. endedBelow checks once and wakes only if behind. Silence and waiting cover your children and squad workers. Add sessionId to watch just one.` },
    note: { type: 'string', required: true, description: 'What to check, repeated in the wake' },
  },
} as const;

const sessions = z.array(sessionIdSchema).min(1).max(100).transform(ids => [...new Set(ids)]);
const taskId = z.string().max(300).regex(/^(?:squad|pool)_[\w-]+\/\S+$/);
const all = z.array(z.union([sessionIdSchema, taskId])).min(1).max(200).transform(ids => [...new Set(ids)]);
const minutes = z.number().int().min(1).max(LIFETIME / MINUTE);
const condition = z.union([
  z.strictObject({ session: sessionIdSchema }),
  z.strictObject({ all }),
  z.strictObject({ any: sessions }),
  z.strictObject({ task: taskId }),
  z.strictObject({ squad: z.string().regex(/^squad_[\w-]+$/), afterMinutes: minutes, endedBelow: z.number().int().min(1).max(200) }),
  z.strictObject({ silentMinutes: minutes, sessionId: sessionIdSchema.optional() }),
  z.strictObject({ waitingMinutes: minutes, sessionId: sessionIdSchema.optional() }),
  z.strictObject({ at: z.iso.datetime({ offset: true }) }),
]);
const conditions = z.union([condition.transform(value => [value]), z.array(condition).min(1).max(32)]);
const alarmArgs = z.strictObject({
  note: z.string().trim().min(1).max(1000),
  when: z.preprocess(value => {
    const text = z.string().safeParse(value);
    return text.success ? parseJson(text.data) : value;
  }, conditions),
});
type Condition = z.output<typeof condition>;
type Member = Team['members'][number];
export type AlarmSources = Pick<BoardSources, 'readTeam' | 'readSquads'>;

const nextTime = (when: Condition[], start: number, now: number) => Math.min(start + LIFETIME, ...when.map(c => {
  if ('at' in c) return Date.parse(c.at);
  if ('squad' in c) {
    const deadline = start + c.afterMinutes * MINUTE;
    return deadline > now ? deadline : now + MINUTE;
  }
  return now + MINUTE;
}));

export const prepareAlarm = (raw: Parameters<typeof alarmArgs.safeParse>[0], now: number, owner?: string, sources?: AlarmSources) => {
  const parsed = alarmArgs.safeParse(raw);
  if (!parsed.success) throw Object.assign(new Error(`An alarm takes note (1 to 1000 characters) and when (one condition or an array of up to 32): ${EXAMPLES}`), { status: 400 });
  const { note, when } = parsed.data;
  for (const c of when) {
    const tasks = 'task' in c ? [c.task] : 'all' in c ? c.all.filter(id => id.includes('/')) : [];
    for (const id of tasks) {
      const slash = id.indexOf('/');
      const squad = owner && sources?.readSquads(owner, storedId(id.slice(0, slash))).squads[0];
      if (!squad || !squad.pool.tasks.some(t => t.key === id.slice(slash + 1))) {
        throw Object.assign(new Error('Use squad_…/key for an existing task in a squad you own. Coordinators wait with report state waiting.'), { status: 400 });
      }
    }
    if ('squad' in c && owner && sources && !sources.readSquads(owner, storedId(c.squad)).squads.length) {
      throw Object.assign(new Error('Unknown squad. Use a squad id like squad_abc from squad.list, without a task key or batch number.'), { status: 400 });
    }
    if ('at' in c && !(Date.parse(c.at) > now && Date.parse(c.at) <= now + LIFETIME)) {
      throw Object.assign(new Error('at must be a future ISO date and time with a time zone within 7 days'), { status: 400 });
    }
  }
  return {
    type: ALARM.source, title: ALARM.title, label: note.replace(/\s+/g, ' ').slice(0, 80),
    args: { note, when: JSON.stringify(when) }, state: null,
    firstCheckInMs: nextTime(when, now, now) - now,
  };
};

const cut = (text: string, size: number) => text.length <= size ? text : `${text.slice(0, size - 1)}…`;
const answer = (member: Member, size: number) => {
  const { sessionId, state, lastReport } = member;
  return `${sessionId} ${state}:\n${cut(lastReport?.summary ?? '', size)}`;
};
const savedAnswers = z.record(z.string(), z.string());
const finished = (member: Member) => (member.state === 'done' || member.state === 'failed')
  && member.lastReport && member.lastReport.at >= (member.assignedAt ?? 0);

type Duration = Extract<Condition, { waitingMinutes: number } | { silentMinutes: number }>;
const elapsed = (c: Duration, now: number, id: string, progress: number | null, since?: number | null, what?: string | null) => {
  if ('waitingMinutes' in c) {
    if (since != null && now - since >= c.waitingMinutes * MINUTE) return `${id} has waited ${Math.floor((now - since) / MINUTE)} min for ${cut(what ?? 'its work', 240)}.`;
  } else if (progress != null && now - progress >= c.silentMinutes * MINUTE) {
    return `${id} has been silent for ${Math.floor((now - progress) / MINUTE)} min.`;
  }
};

const checkTeamDuration = (c: Duration, members: Map<string, Member>, now: number) => {
  for (const member of members.values()) {
    const { sessionId, state, wait, stateSince } = member;
    if (c.sessionId && sessionId !== c.sessionId) continue;
    if (state !== 'working' && state !== 'waiting') continue;
    const since = wait?.since ?? (state === 'waiting' ? stateSince : null);
    const progress = Math.max(member.assignedAt ?? 0, member.lastProgressAt ?? 0, member.lastReport?.at ?? 0, wait?.lastOutputAt ?? 0, since ?? 0) || stateSince;
    const result = elapsed(c, now, sessionId, progress, since, wait?.for);
    if (result) return result;
  }
};

const checkSquadDuration = (c: Duration, { squads }: ReturnType<AlarmSources['readSquads']>, now: number) => {
  for (const { pool } of squads) {
    for (const { key, state, attempt } of pool.tasks) {
      if (state !== 'running' || !attempt || (c.sessionId && c.sessionId !== attempt.sessionId)) continue;
      const update = attempt.updates?.at(-1);
      const since = update?.state === 'waiting' ? attempt.waitSince : undefined;
      const progress = Math.max(attempt.progressAt ?? 0, attempt.claimedAt ?? 0, attempt.lastOutputAt ?? 0, since ?? 0) || null;
      const result = elapsed(c, now, `${shownId(pool.poolId)}/${key}`, progress, since, update?.waitingFor ?? update?.summary);
      if (result) return result;
    }
  }
};

const checkMembers = (c: Extract<Condition, { session: string } | { all: string[] } | { any: string[] }>, members: Map<string, Member>, saved: Map<string, string>, taskResult: (id: string) => string | undefined) => {
  const ids = 'session' in c ? [c.session] : 'all' in c ? c.all : c.any;
  const size = Math.floor(ANSWER_LIMIT / ('all' in c ? ids.length : 1));
  const results: string[] = [];
  for (const id of ids) {
    const member = members.get(id);
    if (!('all' in c)) {
      if (member && finished(member)) return `Full answer: session.messages {sessionId:"${id}"}\n${answer(member, size)}`;
      continue;
    }
    const key = `${size}:${id}`;
    if (!saved.has(key) && id.includes('/')) {
      const result = taskResult(id);
      if (result) saved.set(key, cut(`${id}: ${result}`, size));
    }
    if (!saved.has(key) && member && finished(member)) saved.set(key, answer(member, size));
    const result = saved.get(key);
    if (result) results.push(result);
  }
  if (results.length === ids.length) return `All ${ids.length} finished. Full answers: session.messages or squad.result.\n${cut(results.join('\n'), ANSWER_LIMIT)}`;
};

export const createAlarmCheck = (sources: AlarmSources, now: () => number) => {
  const teams = new Map<string, Promise<Map<string, Member>>>();
  const squads = new Map<string, ReturnType<AlarmSources['readSquads']>>();
  const readSquads = (owner: string, id?: string) => {
    const key = `${owner}:${id ?? ''}`;
    const known = squads.get(key);
    if (known) return known;
    const result = sources.readSquads(owner, id);
    squads.set(key, result);
    return result;
  };
  const team = (owner: string) => {
    const known = teams.get(owner);
    if (known) return known;
    const reading = sources.readTeam(owner).then(({ members }) => new Map(members.map(m => [m.sessionId, m])));
    teams.set(owner, reading);
    return reading;
  };
  return async (wait: Wait) => {
    const parsed = alarmArgs.safeParse(wait.args);
    if (!parsed.success) {
      wait.wake = { outcome: 'ended', summary: 'The saved alarm conditions could not be read', messageID: null };
      return;
    }
    const { when } = parsed.data;
    const expires = wait.startedAt + LIFETIME;
    const saved = new Map(Object.entries(savedAnswers.safeParse(wait.state).data ?? {}));
    let summary: string | undefined;
    let unavailable = false;
    const taskResult = (id: string) => {
      try {
        const slash = id.indexOf('/');
        const squad = readSquads(wait.sessionID, storedId(id.slice(0, slash))).squads[0];
        const task = squad?.pool.tasks.find(t => t.key === id.slice(slash + 1));
        return task && taskEnding(task, squad?.pool);
      } catch {
        unavailable = true;
      }
    };
    const satisfied = new Set<Condition>();
    for (const c of when) {
      if ('at' in c) {
        if (Date.parse(c.at) <= now()) summary = `Time reached: ${c.at}.`;
      } else if ('squad' in c) {
        if (now() < wait.startedAt + c.afterMinutes * MINUTE) continue;
        try {
          const squad = readSquads(wait.sessionID, storedId(c.squad)).squads[0];
          if (!squad) {
            unavailable = true;
            continue;
          }
          const rows = squadItems(squad, now());
          const ended = rows.filter(row => ['submitted', 'landed', 'stopped', 'dropped'].includes(row.state)).length;
          if (['done', 'stopping', 'stopped'].includes(squad.pool.state) || ended === rows.length || ended >= c.endedBelow) {
            satisfied.add(c);
            continue;
          }
          const working = rows.filter(row => row.state === 'working' && !row.stuck).length;
          const stuck = rows.filter(row => row.stuck || row.state === 'stopped').length;
          const waiting = rows.filter(row => row.state === 'needs decision').length;
          summary = `${c.squad}: ${ended} of ${rows.length} ended, ${working} working, ${stuck} stuck, ${waiting} waiting for an answer.`;
        } catch {
          unavailable = true;
        }
      } else if ('task' in c) {
        const slash = c.task.indexOf('/');
        const squadId = c.task.slice(0, slash);
        const key = c.task.slice(slash + 1);
        const result = taskResult(c.task);
        if (result) summary = `${c.task} finished. Full answer: squad.result ${JSON.stringify({ squadId, squad: { key } })}\n${cut(result, ANSWER_LIMIT)}`;
      } else {
        let members = new Map<string, Member>();
        try {
          if (!('all' in c) || c.all.some(id => !id.includes('/') && !saved.has(`${Math.floor(ANSWER_LIMIT / c.all.length)}:${id}`))) {
            members = await team(wait.sessionID);
          }
        } catch {
          unavailable = true;
        }
        summary = 'waitingMinutes' in c || 'silentMinutes' in c
          ? checkTeamDuration(c, members, now())
          : checkMembers(c, members, saved, taskResult);
        if (!summary && ('waitingMinutes' in c || 'silentMinutes' in c)) {
          try {
            summary = checkSquadDuration(c, readSquads(wait.sessionID), now());
          } catch {
            unavailable = true;
          }
        }
      }
      if (summary) break;
    }
    const pending = when.filter(c => !satisfied.has(c));
    if (!pending.length) return 'silent';
    if (summary) wait.wake = { outcome: 'fired', summary, messageID: null };
    else if (now() >= expires) wait.wake = { outcome: 'ended', summary: `The 7 days ran out${unavailable ? ' and some conditions could not be checked' : ''}`, messageID: null };
    else {
      wait.state = Object.fromEntries(saved);
      if (satisfied.size) wait.args.when = JSON.stringify(pending);
      wait.nextCheckAt = nextTime(pending, wait.startedAt, now());
    }
  };
};
