import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/pools/${name}.js`)));
const [ending, resume, coordinator] = await Promise.all(['task-ending', 'resume', 'coordinator'].map(load));
const boss = { key: 'coordinator', state: 'done', answer: 'yes', summary: 'old', accepted: true };
const tasks = [boss,
  { key: 'finished', state: 'done', batch: 1, outcome: 'pass', summary: 'ok' },
  { key: 'open', batch: 1, state: 'queued', history: [{ finishedAt: 1 }] },
  { key: 'ask', state: 'blocked', question: 'why?', batch: 1 },
  { key: 'excluded', state: 'cancelled', batch: 1 },
  { key: 'silent', state: 'running', batch: 1, attempt: { placed: { name: 'remote' }, claimedAt: 20, stallAt: 20 } },
  { key: 'fail', batch: 1, state: 'done', outcome: 'partial', summary: 'failed  input' },
];
const pool = { poolId: 'pool_id', goal: 'old', tasks, roles: [], state: 'running', requests: [{ outcome: 'next', authority: 'local', batch: 1 }],
  outbox: [{ kind: 'result' }, { kind: 'question', text: 'keep' }, { kind: 'question', key: 'excluded' }] };
const before = Date.now;
Date.now = () => 234;
try {
  const id = ending.batchId(pool.poolId, 1);
  assert.equal(ending.batchResult(pool, id), undefined);
  const lines = tasks.map(t => ending.taskEnding(t, pool));
  ending.rememberEndings(pool);
  const first = tasks[5].firstEnding;
  assert.equal(first.state, 'silent');
  assert.equal(resume.parkCoordinator(pool, tasks[2]), false);
  resume.stopSquad(pool);
  assert.throws(() => resume.resumeStopped(pool), /fully stopped/);
  delete tasks[5].attempt;
  tasks[5].state = 'cancelled';
  ending.rememberEndings(pool);
  assert.equal(tasks[5].firstEnding, first);
  const batch = ending.batchResult(pool, id);
  assert.match(batch, /5 of 6 finished/);
  pool.state = 'stopped';
  resume.resumeStopped(pool);
  assert.equal(tasks[2].firstEnding, undefined);
  assert.equal(tasks[3].question, 'why?');
  assert.equal(tasks[4].state, 'cancelled');
  assert.equal(boss.state, 'queued');
  assert.equal(pool.goal, 'next');
  assert.equal(coordinator.currentRequest(pool), pool.requests[0]);
  console.log(JSON.stringify({ lines, batch, pool }));
} finally { Date.now = before; }
