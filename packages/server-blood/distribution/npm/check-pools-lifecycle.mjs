import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/pools/${name}.js`)));
const { create, claim, settle, mutate, validateReport } = await load('queue');
const { report } = await load('contracts');
const now = Date.now;
Date.now = () => 303;
try {
  const pool = create('owner', '/tmp', { goal: 'Build', approvedModels: ['p/m'], tasks: [
    { key: 'one', brief: 'Compile' }, { key: 'two', role: 'verify', verifies: 'one', brief: 'Check' },
  ] });
  pool.poolId = 'pool_x';
  pool.pid = 1;
  const [one, two] = pool.tasks;
  const held = new Map();
  const sentinel = new Error('test');
  assert.throws(() => claim(pool, held, () => { throw sentinel; }), error => error === sentinel);
  assert.equal(one.attempt, undefined);
  assert.equal(claim(pool, held, undefined, two), undefined);
  const prompts = [];
  for (const [task, outcome] of [[one, 'pass'], [two, 'fail'], [one, 'pass'], [two, 'pass']]) {
    assert.equal(claim(pool, held), task);
    const { attempt } = task;
    assert.equal(attempt.profile, pool.roles.find(row => row.name === task.role));
    prompts.push(attempt.prompt.replaceAll(attempt.fence, 'fence').replace(/oc-squad-[a-f0-9]{32}-/g, 'oc-squad-fence-'));
    attempt.report = report.parse({ state: 'done', outcome, summary: outcome, evidence: ['proof'] });
    settle(pool, task, '', undefined, null, undefined, 'context');
    assert.equal(task.attempt, undefined);
    assert.equal(task.history.at(-1).report, attempt.report);
  }
  assert.equal(one.accepted, true);
  assert.equal(two.attempts, 2);
  assert.throws(() => validateReport(two, { state: 'done', tasks: [], evidence: [] }), /explicit outcome/);
  assert.equal(pool.state, 'done');
  mutate(pool, 'squad.close');
  assert.throws(() => mutate(pool, 'squad.resume'), /permanently closed/);
  console.log(JSON.stringify({ prompts, tasks: pool.tasks.map(({ state, summary, reworks, attempts }) => ({ state, summary, reworks, attempts })) }));
} finally { Date.now = now; }
