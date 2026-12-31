import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = root => import(pathToFileURL(resolve(root, 'lib/work-board/session-items.js')));
const { sessionItems } = await load(process.argv[3]);
const prior = await load(process.argv[2]);
const member = { sessionId: 's1', stateSince: 12, machineId: 'remote', assignedAt: 32, assignments: 2,
  model: 'test', machine: 'other', tokens: 10, cost: null, subtree: { active: true, tokens: 25, cost: null } };
const wait = { since: 9, running: ['job'], firstEstimate: 1, lastOutputAt: 10 };
const members = ['done', 'needs-decision', 'failed', 'waiting', 'working', 'idle', 'unknown', 'blocked']
  .flatMap(state => [{ ...member, state }, { ...member, state, wait, lastReport: { at: 45, summary: 'next', state: 'waiting' } }]);
members.push({ ...member, state: 'idle', assignedAt: 160000 }, { ...member, state: 'idle', assignedAt: null, tokens: null },
  { ...member, state: 'idle', lastReport: { at: 20, state: 'done' } });
const team = { members, at: 180000 };
const rows = sessionItems(team);
assert.ok(rows.every(({ machineId }) => machineId === 'remote'));
assert.deepEqual(rows, prior.sessionItems(team));
const [stalled] = sessionItems({ ...team, members: [{ ...member, state: 'working', providerStall: { since: 800 } }] });
assert.deepEqual(stalled.cause, { code: 'silent', at: 800 });
assert.equal(stalled.stuck, true);
assert.equal(stalled.state, 'stopped');
console.log('Board session states, idle grace, remote machines, subtree spend and provider stalls match');
