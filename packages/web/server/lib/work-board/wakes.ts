import { z } from 'zod';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { parseInput, wakeChoice } from '../watch/contracts.js';
import type { createWatchRuntime } from '../watch/runtime.js';
import type { WorkBoard } from './board.js';
import type { BoardItem } from './contracts.js';
import type { Squad } from './squad-items.js';
import { batchId } from '../pools/task-ending.js';

export type Wakes = ReturnType<typeof createWatchRuntime>['wakes'];
const change = z.object({ item: z.string().min(1), wakeOnDone: z.union([z.literal(false), wakeChoice]) });
const key = (item: BoardItem) => item.machineId ? `${item.machineId}:${item.id}` : item.id;
const running = (item: BoardItem) => item.kind === 'session' && item.cause?.code !== 'notStarted'
  && ['working', 'planned', 'ready', 'needs decision'].includes(item.state);

export function activeBatches(squads: Squad[]) {
  const batches = new Map<string, string>();
  for (const { pool } of squads) {
    if (pool.requests) {
      if (pool.state !== 'stopped') for (const request of pool.requests) {
        if (!request.result) batches.set(batchId(pool.poolId, request.batch), request.outcome.slice(0, 80));
      }
      continue;
    }
    for (const task of pool.tasks) {
      if (!task.batch || task.firstEnding) continue;
      const id = batchId(pool.poolId, task.batch);
      if (!batches.has(id)) batches.set(id, (pool.title ?? pool.goal).replace(/\s+/g, ' ').slice(0, 80));
    }
  }
  return batches;
}

export function showWakes(owner: string, items: BoardItem[], wakes: Wakes, squads: Squad[]) {
  const { requests } = wakes.read(owner);
  const enabled = new Set(requests.filter(r => !r.done && !r.muted).map(r => r.item));
  for (const item of items.filter(running)) {
    item.wake = `finish wake: ${enabled.has(key(item)) ? 'on' : 'off'}`;
  }
  const lines: string[] = [];
  for (const [id, title] of activeBatches(squads)) {
    const row = items.find(item => item.kind === 'squad' && id.startsWith(`${item.id}#`));
    const wake = `finish wake: ${enabled.has(id) ? 'on' : 'off'}`;
    if (!row) lines.push(`Squad ${id} "${title}" ${wake}`);
    else if (!row.wake) row.wake = `${id.slice(row.id.length)} ${wake}`;
    else if (row.wake.length < 260) row.wake += `, ${id.slice(row.id.length)} ${wake}`;
    else if (!row.wake.endsWith('…')) row.wake += ', …';
  }
  return lines;
}

export async function changeWake(owner: string, input: Pick<ControlInput, 'item' | 'wakeOnDone'>, board: WorkBoard, wakes: Wakes) {
  const { item, wakeOnDone } = parseInput(change.safeParse(input));
  const { revision } = wakes.read(owner);
  let target = item;
  if (item.startsWith('squad_')) {
    if (!board.batches(owner).has(item)) throw new OpenChamberControlError('Use a running squad batch id from lead.board, such as squad_…#1.', 404);
  } else {
    const { items } = await board.items(owner);
    const found = items.find(row => running(row) && (row.id === item || key(row) === item));
    if (!found) throw new OpenChamberControlError('Use a running session or squad batch from lead.board.', 404);
    target = key(found);
  }
  wakes.change(owner, target, wakeOnDone, revision);
  return { item, wakeOnDone: Boolean(wakeOnDone) };
}
