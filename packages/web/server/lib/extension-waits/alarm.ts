import { z } from 'zod';
import { shownId, storedId } from '../pools/names.js';
import type { BoardSources } from '../work-board/board.js';
import type { Team } from '../work-board/session-items.js';
import { parseJson, sessionIdSchema, type Wait } from './wait-file.js';

const MINUTE = 60_000;
const LIFETIME = 7 * 24 * 60 * MINUTE;
const ANSWER_LIMIT = 4000;
const EXAMPLES = '{session:"ses_…"}, {all:["ses_…","ses_…"]}, {any:["ses_…","ses_…"]}, {task:"squad_…/key"}, {silentMinutes:30}, {waitingMinutes:60}, {at:"ISO date and time with offset"}';

export const ALARM = {
  source: 'alarm', extension: 'OpenChamber', title: 'Alarm',
  description: 'Wake once within 7 days. Use one condition or an array for whichever comes first.',
  params: {
    when: { type: 'condition or array', required: true, description: `${EXAMPLES}. Silence and waiting cover your children and squad workers. Add sessionId to watch just one.` },
    note: { type: 'string', required: true, description: 'What to check, repeated in the wake' },
  },
} as const;

const sessions = z.array(sessionIdSchema).min(1).max(100).transform(ids => [...new Set(ids)]);
const minutes = z.number().int().min(1).max(LIFETIME / MINUTE);
const condition = z.union([
  z.strictObject({ session: sessionIdSchema }),
  z.strictObject({ all: sessions }),
  z.strictObject({ any: sessions }),
  z.strictObject({ task: z.string().max(300).regex(/^(?:squad|pool)_[\w-]+\/\S+$/) }),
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

const nextTime = (when: Condition[], fallback: number) => Math.min(fallback, ...when.flatMap(c => 'at' in c ? Date.parse(c.at) : []));

export const prepareAlarm = (raw: Parameters<typeof alarmArgs.safeParse>[0], now: number) => {
  const parsed = alarmArgs.safeParse(raw);
  if (!parsed.success) throw Object.assign(new Error(`An alarm takes note (1 to 1000 characters) and when (one condition or an array of up to 32): ${EXAMPLES}`), { status: 400 });
  const { note, when } = parsed.data;
  for (const c of when) {
    if ('at' in c && !(Date.parse(c.at) > now && Date.parse(c.at) <= now + LIFETIME)) {
      throw Object.assign(new Error('at must be a future ISO date and time with a time zone within 7 days'), { status: 400 });
    }
  }
  return {
    type: ALARM.source, title: ALARM.title, label: note.replace(/\s+/g, ' ').slice(0, 80),
    args: { note, when: JSON.stringify(when) }, state: null,
    firstCheckInMs: nextTime(when, now + (when.every(c => 'at' in c) ? LIFETIME : MINUTE)) - now,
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

const checkMembers = (c: Exclude<Condition, Duration | { task: string } | { at: string }>, members: Map<string, Member>, saved: Map<string, string>) => {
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
    if (!saved.has(key) && member && finished(member)) saved.set(key, answer(member, size));
    const result = saved.get(key);
    if (result) results.push(result);
  }
  if (results.length === ids.length) return `All ${ids.length} finished. Full answers: session.messages with each sessionId from this alarm.\n${cut(results.join('\n'), ANSWER_LIMIT)}`;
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
    for (const c of when) {
      if ('at' in c) {
        if (Date.parse(c.at) <= now()) summary = `Time reached: ${c.at}.`;
      } else if ('task' in c) {
        const slash = c.task.indexOf('/');
        const squadId = c.task.slice(0, slash);
        const key = c.task.slice(slash + 1);
        try {
          const squad = readSquads(wait.sessionID, storedId(squadId)).squads[0];
          const task = squad?.pool.tasks.find(t => t.key === key);
          if (task?.state === 'done') summary = `${c.task} done. Full answer: squad.result ${JSON.stringify({ squadId, squad: { key } })}\n${cut(task.summary ?? '', ANSWER_LIMIT)}`;
        } catch {
          unavailable = true;
        }
      } else {
        try {
          const members = await team(wait.sessionID);
          summary = 'waitingMinutes' in c || 'silentMinutes' in c
            ? checkTeamDuration(c, members, now())
            : checkMembers(c, members, saved);
        } catch {
          unavailable = true;
        }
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
    if (summary) wait.wake = { outcome: 'fired', summary, messageID: null };
    else if (now() >= expires) wait.wake = { outcome: 'ended', summary: `The 7 days ran out${unavailable ? ' and some conditions could not be checked' : ''}`, messageID: null };
    else {
      wait.state = Object.fromEntries(saved);
      wait.nextCheckAt = nextTime(when, Math.min(expires, now() + MINUTE));
    }
  };
};
