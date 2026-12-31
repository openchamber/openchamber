import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = (root, name) => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
const root = process.argv[3];
const { runItem } = await load(root, 'work-board/run-items');
const prior = await load(process.argv[2], 'work-board/run-items');
const { createMarks, applyMark, canJudge } = await load(root, 'work-board/marks');
const { loadSqliteOpener } = await load(root, 'message-search/sqlite');
const usage = { input: 1, output: 2, reasoning: 3, cacheRead: 4, cacheWrite: 5, cost: 0.02 };
const machine = { name: 'remote' };
const run = { id: 'wf_1', name: 'test', attempt: 2, createdAt: 1, endedAt: 12, currentPhase: 'test',
  agents: [{ state: 'completed', machine, usage }, { state: 'failed', machine, usage }], questions: [] };
for (const state of ['running', 'waiting', 'awaiting-approval', 'stopped', 'declined', 'failed', 'completed']) {
  const input = { ...run, state, resultPreview: 42 };
  const row = runItem(input);
  assert.deepEqual(row, prior.runItem(input));
  assert.deepEqual(row.result, state === 'completed' ? { summary: '42' } : undefined);
}
const item = runItem({ ...run, state: 'completed' });
assert.equal(canJudge(item), true);
assert.equal(applyMark(item, 11), item);
assert.equal(canJudge({ ...item, settledBy: 'review' }), false);
const db = loadSqliteOpener()(':memory:');
try {
  db.exec('CREATE TABLE board_marks(owner TEXT, item TEXT NOT NULL, through INTEGER, at INTEGER, PRIMARY KEY(owner,item))');
  const marks = createMarks(() => db);
  marks.save('owner', [item], 20);
  assert.throws(() => marks.save('owner', [{ ...item, resultAt: 30 }, { ...item, id: null }], 40));
  assert.equal(marks.read('owner').get(item.id), 12);
  assert.equal(marks.read('other').size, 0);
  assert.equal(applyMark(item, 12).state, 'landed');
} finally { db.close(); }
console.log('Run placement, machine usage, result previews, stale marks and atomic rollback match');
