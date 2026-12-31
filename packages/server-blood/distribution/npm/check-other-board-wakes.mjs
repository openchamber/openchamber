import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const { activeBatches, changeWake, showWakes } = await load('work-board/wakes');
const { OpenChamberControlError } = await load('openchamber-control/error');
const squads = [
  { pool: { poolId: 'pool_x', requests: [{ batch: 1, outcome: 'a' }, { batch: 2, outcome: 'done', result: {} }] } },
  { pool: { poolId: 'pool_y', tasks: [{ batch: 1 }, { batch: 1 }, { batch: 2, firstEnding: {} }], goal: 'b\n c' } },
  { pool: { poolId: 'pool_z', state: 'stopped', requests: [{ batch: 3, outcome: 'd' }] } },
];
const items = [
  { kind: 'session', id: 'ses1', state: 'working', machineId: 'node' },
  { kind: 'session', id: 'ses2', state: 'planned', cause: { code: 'notStarted' } },
  { kind: 'squad', id: 'squad_x' },
];
const changes = [];
const state = { requests: [{ item: 'node:ses1', muted: true }, { item: 'squad_x#1' }], revision: 'r1' };
const wakes = { read: () => state, change: (...args) => changes.push(args) };
const board = { batches: () => activeBatches(squads), async items() { state.revision = 'r2'; return { items }; } };
assert.deepEqual([...board.batches()], [['squad_x#1', 'a'], ['squad_y#1', 'b c']]);
assert.deepEqual(showWakes('lead', items, wakes, squads), ['Squad squad_y#1 "b c" finish wake: off']);
assert.equal(items[0].wake, 'finish wake: off');
assert.equal(items[1].wake, undefined);
assert.equal(items[2].wake, '#1 finish wake: on');
const change = (item, wakeOnDone) => changeWake('lead', { item, wakeOnDone }, board, wakes);
assert.deepEqual(await change('ses1', { note: ' done ' }), { item: 'ses1', wakeOnDone: true });
assert.deepEqual(await change('squad_x#1', false), { item: 'squad_x#1', wakeOnDone: false });
assert.deepEqual(changes, [['lead', 'node:ses1', { note: 'done' }, 'r1'], ['lead', 'squad_x#1', false, 'r2']]);
for (const item of ['squad_x#2', 'ses2']) {
  await assert.rejects(change(item, true), error => error instanceof OpenChamberControlError && error.statusCode === 404);
}
await assert.rejects(change('ses1', { group: 'old', total: 2 }), { statusCode: 400 });
console.log('Board wake revisions, machine keys, unfinished batches, muted requests and status codes match ee5');
