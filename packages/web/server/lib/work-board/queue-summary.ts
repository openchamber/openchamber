import { coordinatorTask, members } from '../pools/coordinator.js';
import { parked } from '../pools/member-wait.js';
import { oneLine } from './contracts.js';
import type { Squad } from './squad-items.js';

type Counts = Map<string, { count: number; text: string }>;

function common(counts: Counts) {
  const [first] = [...counts.values()].sort((a, b) => b.count - a.count);
  if (!first) return '';
  const { count, text } = first;
  if (!text.startsWith('Waiting for ')) return ` · ${count} blocked: ${text}`;
  return ` · ${count} ${count === 1 ? 'waits' : 'wait'} for ${text.slice('Waiting for '.length)}`;
}

export function queueSummary(squads: Squad[]) {
  const team: Counts = new Map();
  const lines: string[] = [];
  const silent: { age: number; text: string }[] = [];
  const undelivered: { age: number; text: string }[] = [];
  const stopped: string[] = [];
  let stoppedTasks = 0;
  let working = 0;
  let waiting = 0;
  for (const { pool, status } of squads) {
    const title = oneLine(pool.title ?? pool.goal, 90);
    if (pool.state === 'stopped') {
      stopped.push(title);
      stoppedTasks += members(pool).length;
      continue;
    }
    if (pool.state === 'done') continue;
    for (const task of members(pool)) {
      const name = `"${task.title ?? task.key}" in ${title}`;
      const attempt = task.attempt;
      if (parked(attempt) && attempt?.waitSince !== undefined) {
        const age = status.now - attempt.waitSince;
        const summary = oneLine(attempt.updates?.at(-1)?.summary ?? '', 80);
        if (age > 600000) silent.push({ age, text: `Parked: ${name} has needed "${summary}" for ${Math.floor(age / 60000)} min` });
      } else if (attempt?.idleSince !== undefined && !attempt.jobRunning) {
        const age = status.now - attempt.idleSince;
        if (age > 600000) silent.push({ age, text: `Silent: ${name} has an open assignment and no turn for ${Math.floor(age / 60000)} min` });
      }
      const pending = pool.messages.filter(message => message.pending.includes(task.key));
      if (pending.length) {
        const age = status.now - Math.min(...pending.map(m => m.at));
        undelivered.push({ age, text: `Undelivered: ${pending.length} messages to ${name}, oldest ${age < 60000 ? `${Math.floor(age / 1000)} s` : `${Math.floor(age / 60000)} min`}` });
      }
    }
    const own: Counts = new Map();
    const manager = coordinatorTask(pool)?.key;
    for (const task of status.tasks) {
      if (task.parked && !task.replyTo && task.key !== manager) {
        const text = oneLine(task.parked.replace('parked, ', '').replace(/ \(\d+ min\)$/, ''), 220);
        for (const counts of [own, team]) counts.set(text, { count: (counts.get(text)?.count ?? 0) + 1, text });
      }
      if (task.state !== 'queued' || task.replyTo || task.key === manager) continue;
      const seen = new Set<string>();
      for (const [index, reason] of (task.reasons ?? []).entries()) {
        const blocker = task.waitingFor?.[index];
        if (!blocker) continue;
        const resource = blocker.reason === 'resource';
        const key = resource ? `resource:${blocker.name}` : `${pool.poolId}:${blocker.reason}:${'key' in blocker ? blocker.key : reason.name ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const text = resource && reason.text.startsWith(`"${blocker.name}" held by `)
          ? `Waiting for "${blocker.name}",${reason.text.slice(blocker.name.length + 2)}` : reason.text;
        for (const counts of [own, team]) counts.set(key, { count: (counts.get(key)?.count ?? 0) + 1, text: oneLine(text, 220) });
      }
    }
    working += status.running;
    waiting += status.queued;
    lines.push(`${oneLine(pool.title ?? pool.goal, 90)}: ${status.running} working, ${status.queued} waiting${common(own)}`);
  }
  if (!lines.length && !stopped.length) return { header: '', footer: '' };
  const result = [`${working} working, ${waiting} waiting${common(team)}`];
  for (const group of [silent, undelivered]) result.push(...group.sort((a, b) => b.age - a.age).slice(0, 3).map(row => row.text));
  let room = 1800;
  for (const [index, line] of lines.entries()) {
    if (line.length > room) {
      result.push(`… ${lines.length - index} more squads`);
      break;
    }
    result.push(line);
    room -= line.length + 1;
  }
  const prefix = `${stoppedTasks} tasks in ${stopped.length} stopped squads: `;
  const suffix = stopped.length > 3 ? `, and ${stopped.length - 3} more` : '';
  const titleRoom = Math.floor((300 - prefix.length - suffix.length - 4) / 3);
  const footer = stopped.length ? prefix + stopped.slice(0, 3).map(title => oneLine(title, titleRoom)).join(', ') + suffix : '';
  return { header: result.join('\n'), footer };
}
