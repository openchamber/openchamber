import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = root => import(pathToFileURL(resolve(root, 'lib/work-board/squad-items.js')));
const api = await load(process.argv[3]);
const prior = await load(process.argv[2]);
const spent = { tokens: 10, cost: 0.1, missing: false };
const tasks = [
  { state: 'running', attempt: { claimedAt: 1, updates: [{ state: 'waiting', summary: 'jobs', minutes: 2 }], waitSince: 7 } },
  { state: 'done', outcome: 'pass', summary: 'ready' },
  { state: 'done', outcome: 'fail', summary: 'failed', question: 'why?', escalated: true },
  { state: 'blocked', question: 'where?', history: [{ sessionId: 's1', report: { question: 'where?' } }] },
  { state: 'done', outcome: 'partial', summary: 'partial', followUp: { squadId: 'pool_x', key: 'name', attempt: 2 } },
  { state: 'cancelled', reason: 'enough' }, { state: 'done', verifies: '1', outcome: 'fail' },
].map((task, index) => ({ ...task, key: String(index), attempts: 1, brief: 'test', title: 'work' }));
const pool = { poolId: 'pool_a', state: 'running', tasks, revision: 1, goal: 'example' };
const status = { tasks: tasks.map(({ key }) => ({ key, spent, worker: 'fresh' })), tokens: 10, cost: 0.1, running: 1, queued: 0, blocked: 1 };
const squad = { pool, status };
assert.deepEqual(api.squadItems(squad, 123), prior.squadItems(squad, 123));
let reads = 0;
const cached = api.rememberFollowUps(() => { reads++; return pool; });
const ids = cached(pool);
assert.deepEqual(ids, ['squad_x/name@2']);
assert.equal(cached(pool), ids);
assert.notEqual(cached({ ...pool, revision: 2 }), ids);
assert.equal(reads, 2);
tasks.push({ state: 'queued', key: 'new', brief: 'queued' });
status.tasks.push({ key: 'new', reasons: [{ code: 'dependsOn', name: 'work' }, { code: 'waits' }], why: 'needs work', spent });
const queued = api.squadItems(squad, 123).at(-1);
assert.equal(queued.state, 'planned');
assert.equal(queued.cause.count, 1);
assert.match(api.squadDetail(squad, 123), /squad_a\/new: needs work/);
console.log('Task verdicts, waits, history, dependency causes and revision identity match');
