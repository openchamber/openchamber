import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const { taskResults, taskInputs, completionNote, resultLabel, resultInput } =
    await import(pathToFileURL(resolve(root, 'lib/pools/results.js')));
  const record = { attempt: 1, worker: 'one', report: { state: 'done', summary: 'old', evidence: ['proof'] }, context: 'history' };
  const task = { key: 'work', state: 'done', dependsOn: [], attempts: 2, summary: 'new', history: [record], outcome: 'partial' };
  const check = { key: 'verify', state: 'done', verifies: 'work', dependsOn: [], attempts: 1, summary: 'checked', outcome: 'fail' };
  const next = { key: 'next', state: 'queued', dependsOn: ['work'], attempts: 0 };
  const pool = { poolId: 'pool_one', state: 'running', tasks: [task, check, next] };
  const statuses = pool.tasks.map(({ key }) => ({ key, summary: 'short', waitingFor: [] }));
  const query = value => taskResults(pool, statuses, resultInput.parse(value));
  const history = query({ key: 'work', attempt: 1 });
  assert.equal(history.tasks[0].history[0], record);
  assert.equal(history.tasks[0].evidence, record.report.evidence);
  assert.equal(query({ key: 'work', attempt: 2 }).tasks[0].summary, 'new');
  assert.throws(() => query({ key: 'work', attempt: 3 }), { statusCode: 404 });
  assert.throws(() => query({ key: 'absent' }), { statusCode: 404 });
  assert.throws(() => taskResults(pool, [], {}), /Missing squad task status/);
  const inputs = taskInputs(pool, next);
  assert.deepEqual(JSON.parse(inputs.slice(8)).keys, ['work', 'verify']);
  const reply = taskInputs(pool, { ...next, dependsOn: [], replyTo: 'work', replyAttempt: 1 });
  assert.match(reply, /proof/);
  const page = query({ limit: 1 });
  const labels = pool.tasks.map(resultLabel);
  assert.equal(page.after, 1);
  assert.equal(page.hasMore, true);
  task.evidence = Array(32).fill('x'.repeat(8000));
  const preview = taskInputs(pool, next);
  assert.equal(JSON.parse(preview.slice(8)).truncated, true);
  assert.equal(query({}).tasks.length, 1);
  task.summary = '😀'.repeat(4000);
  check.summary = 'z'.repeat(8000);
  const completion = completionNote(pool);
  assert.match(completion, /1 summaries omitted/);
  return { inputs, preview, reply, labels, history, completion, page };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Verification dependencies, report history, evidence identity and oversized page progress match');
