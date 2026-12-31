import { z } from 'zod';
import { binding } from '../../native.js';
import { shownId, storedId } from '../pools/names.js';
import { taskEnding } from '../pools/task-ending.js';
import { squadItems } from '../work-board/squad-items.js';
import { parseJson, sessionIdSchema, type Wait } from './wait-file.js';
import type * as API from '../../../contracts/lib/extension-waits/alarm.js';
export type { AlarmSources } from '../../../contracts/lib/extension-waits/alarm.js';

const examples = '{session:"ses_…"}, {all:["ses_…","squad_…/key"]}, {any:["ses_…","ses_…"]}, {task:"squad_…/key"}, {squad:"squad_…",afterMinutes:60,endedBelow:10}, {silentMinutes:30}, {waitingMinutes:60}, {at:"ISO date and time with offset"}';
export const ALARM: typeof API.ALARM = {
  source: 'alarm', extension: 'OpenChamber', title: 'Alarm',
  description: 'when:{all:["ses_…","squad_…/key"]} wakes once when all listed sessions and tasks finish. An array of conditions wakes on the first match. Expires in 7 days.',
  params: {
    when: { type: 'condition or array', required: true,
      description: `${examples}. endedBelow checks once and wakes only if behind. Silence and waiting cover your children and squad workers. Add sessionId to watch just one.` },
    note: { type: 'string', required: true, description: 'What to check, repeated in the wake' },
  },
};
const week = 604800000;
const sessions = z.array(sessionIdSchema).min(1).max(100).transform(ids => [...new Set(ids)]);
const taskId = z.string().max(300).regex(/^(?:squad|pool)_[\w-]+\/\S+$/);
const all = z.array(z.union([sessionIdSchema, taskId])).min(1).max(200).transform(ids => [...new Set(ids)]);
const minutes = z.number().int().min(1).max(10080);
const sessionId = sessionIdSchema.optional();
const condition = z.union([
  z.strictObject({ session: sessionIdSchema }), z.strictObject({ all }), z.strictObject({ any: sessions }),
  z.strictObject({ task: taskId }),
  z.strictObject({ squad: z.string().regex(/^squad_[\w-]+$/), afterMinutes: minutes, endedBelow: z.number().int().min(1).max(200) }),
  z.strictObject({ silentMinutes: minutes, sessionId }), z.strictObject({ waitingMinutes: minutes, sessionId }),
  z.strictObject({ at: z.iso.datetime({ offset: true }) }),
]);
const schema = z.strictObject({
  note: z.string().trim().min(1).max(1000),
  when: z.preprocess(value => {
    const text = z.string().safeParse(value);
    return text.success ? parseJson(text.data) : value;
  }, z.union([condition.transform(row => [row]), z.array(condition).min(1).max(32)])),
});
const savedAnswers = z.record(z.string(), z.string());
type Condition = z.output<typeof condition>;
type Team = Awaited<ReturnType<API.AlarmSources['readTeam']>>;
type Squads = ReturnType<API.AlarmSources['readSquads']>;
type Members = Map<string, Team['members'][number]>;
type Task = Squads['squads'][number]['pool']['tasks'][number];
type TaskEnding = (id: string) => string | undefined;
const nextTime = binding<(rows: Condition[], start: number, now: number) => number>('waits.alarmTime');
const behind = binding<(name: string, rows: ReturnType<typeof squadItems>, state: string, endedBelow: number) => string | null>('waits.squad');
const answers = binding<(ids: string[], all: boolean, team: Members, saved: Map<string, string>, ending: TaskEnding) => string | undefined>('waits.answers');
const elapsed = binding<(condition: Condition, row: Team['members'][number] | Task, now: number,
  label: string | undefined) => string | undefined>('waits.duration');
const invalid = (message: string) => Object.assign(new Error(message), { status: 400 });
function split(id: string) {
  const slash = id.indexOf('/');
  return { squadId: id.slice(0, slash), key: id.slice(slash + 1) };
}
export const prepareAlarm: typeof API.prepareAlarm = (raw, now, ...[owner, sources]) => {
  const data = schema.safeParse(raw).data;
  if (!data) throw invalid(`An alarm takes note (1 to 1000 characters) and when (one condition or an array of up to 32): ${examples}`);
  const { note, when } = data;
  for (const row of when) {
    const tasks = 'task' in row ? [row.task] : 'all' in row ? row.all.filter(id => id.includes('/')) : [];
    for (const { squadId, key } of tasks.map(split)) {
      const squad = owner ? sources?.readSquads(owner, storedId(squadId)).squads[0] : undefined;
      if (!squad?.pool.tasks.some(task => task.key === key)) {
        throw invalid('Use squad_…/key for an existing task in a squad you own. Coordinators wait with report state waiting.');
      }
    }
    if ('squad' in row && owner && sources && !sources.readSquads(owner, storedId(row.squad)).squads.length) {
      throw invalid('Unknown squad. Use a squad id like squad_abc from squad.list, without a task key or batch number.');
    }
    const at = 'at' in row ? Date.parse(row.at) : now + 1;
    if (!(at > now && at <= now + week)) throw invalid('at must be a future ISO date and time with a time zone within 7 days');
  }
  return {
    type: ALARM.source, title: ALARM.title, label: note.replace(/\s+/g, ' ').slice(0, 80),
    args: { note, when: JSON.stringify(when) }, state: null, firstCheckInMs: nextTime(when, now, now) - now,
  };
};
const end = (wait: Wait, summary: string, outcome: 'fired' | 'ended' = 'ended') => {
  wait.wake = { outcome, summary, messageID: null };
};
export const createAlarmCheck: typeof API.createAlarmCheck = (sources, now) => {
  const teams = new Map<string, Promise<Members>>();
  const squads = new Map<string, Squads>();
  function readSquads(owner: string, id?: string) {
    const key = `${owner}:${id ?? ''}`;
    const snapshot = squads.get(key) ?? sources.readSquads(owner, id);
    squads.set(key, snapshot);
    return snapshot.squads;
  }
  function readTeam(owner: string) {
    const reading = teams.get(owner) ?? sources.readTeam(owner).then(({ members }) =>
      new Map(members.map(member => [member.sessionId, member])));
    teams.set(owner, reading);
    return reading;
  }
  function endingOf(owner: string, id: string) {
    const { squadId, key } = split(id);
    const pool = readSquads(owner, storedId(squadId))[0]?.pool;
    const task = pool?.tasks.find(item => item.key === key);
    return task && taskEnding(task, pool);
  }
  function checkpoint(owner: string, { squad: name, endedBelow }: Extract<Condition, { squad: string }>) {
    const squad = readSquads(owner, storedId(name))[0];
    if (!squad) throw new Error('Unknown squad');
    return behind(name, squadItems(squad, now()), squad.pool.state, endedBelow);
  }
  function fromSquads(owner: string, row: Condition) {
    const groups = readSquads(owner);
    const at = now();
    for (const { pool } of groups) for (const task of pool.tasks) {
      const answer = elapsed(row, task, at, `${shownId(pool.poolId)}/${task.key}`);
      if (answer) return answer;
    }
  }
  return async wait => {
    const data = schema.safeParse(wait.args).data;
    if (!data) return void end(wait, 'The saved alarm conditions could not be read');
    const saved = new Map(Object.entries(savedAnswers.safeParse(wait.state).data ?? {}));
    const expires = wait.startedAt + week;
    const owner = wait.sessionID;
    let unavailable = false;
    const satisfied = new Set<Condition>();
    const ending: TaskEnding = id => { try { return endingOf(owner, id); } catch { unavailable = true; } };
    for (const row of data.when) {
      let summary;
      try {
        if ('at' in row) {
          if (Date.parse(row.at) <= now()) summary = `Time reached: ${row.at}.`;
        } else if ('squad' in row) {
          if (now() < wait.startedAt + row.afterMinutes * 60000) continue;
          summary = checkpoint(owner, row);
          if (!summary) satisfied.add(row);
        } else if ('task' in row) {
          const { squadId, key } = split(row.task);
          const body = ending(row.task);
          const text = body && body.length > 4000 ? `${body.slice(0, 3999)}…` : body;
          if (text) summary = `${row.task} finished. Full answer: squad.result ${JSON.stringify({ squadId, squad: { key } })}\n${text}`;
        } else {
          const size = 'all' in row ? Math.floor(4000 / row.all.length) : 0;
          const known = 'all' in row && row.all.every(id => id.includes('/') || saved.has(`${size}:${id}`));
          const members: Members = known ? new Map() : await readTeam(owner).catch(() => { unavailable = true; return new Map(); });
          if ('silentMinutes' in row || 'waitingMinutes' in row) {
            const at = now();
            for (const member of members.values()) {
              summary = elapsed(row, member, at, undefined);
              if (summary) break;
            }
          } else summary = answers('session' in row ? [row.session] : 'any' in row ? row.any : row.all, 'all' in row, members, saved, ending);
        }
      } catch { unavailable = true; }
      if (!summary && ('silentMinutes' in row || 'waitingMinutes' in row)) {
        try { summary = fromSquads(owner, row); } catch { unavailable = true; }
      }
      if (!summary) continue;
      return void end(wait, summary, 'fired');
    }
    const pending = data.when.filter(item => !satisfied.has(item));
    if (!pending.length) return 'silent';
    if (now() >= expires) return void end(wait, `The 7 days ran out${unavailable ? ' and some conditions could not be checked' : ''}`);
    wait.state = Object.fromEntries(saved);
    if (satisfied.size) wait.args.when = JSON.stringify(pending);
    wait.nextCheckAt = nextTime(pending, wait.startedAt, now());
  };
};
