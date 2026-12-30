import { coordinatorTask } from '../pools/coordinator.js';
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
  let working = 0;
  let waiting = 0;
  for (const { pool, status } of squads) {
    if (pool.state === 'done' || pool.state === 'stopped') continue;
    const own: Counts = new Map();
    const manager = coordinatorTask(pool)?.key;
    for (const task of status.tasks) {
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
  if (!waiting) return '';
  const result = [`${working} working, ${waiting} waiting${common(team)}`];
  let room = 1800;
  for (const line of lines) {
    if (line.length > room) {
      result.push(`… ${lines.length - result.length + 1} more squads`);
      break;
    }
    result.push(line);
    room -= line.length + 1;
  }
  return result.join('\n');
}
