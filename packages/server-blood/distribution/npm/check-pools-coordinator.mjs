import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const api = await import(pathToFileURL(resolve(process.argv[2], 'lib/pools/coordinator.js')));
const before = Date.now;
Date.now = () => 180000;
try {
  const task = { key: 'coordinator', state: 'done', attempts: 2, answer: 'yes' };
  const member = { key: 'one', title: 'Build', brief: 'test', state: 'queued', dependsOn: [], attempts: 1 };
  const previous = { key: 'past', state: 'done', batch: 1, attempts: 1, findings: [{ id: 'todo', title: 'todo', detail: 'x' }] };
  const request = { outcome: 'new', authority: 'local', batch: 2 };
  const pool = { poolId: 'pool_id', limit: 3, goal: 'goal', authority: 'local', state: 'running', approvedModels: ['p/m'],
    roles: [{ name: 'execute', model: 'p/m' }, { name: 'check', model: 'p/c', instructions: 'Verify. Second sentence.' }],
    tasks: [task, member, previous], requests: [{ outcome: 'old', batch: 1, result: { conclusion: 'met' } }, request],
    messages: [], outbox: [], instructions: ['first'] };
  const report = { state: 'done', tasks: [], evidence: ['ok'], summary: 'ready' };
  const events = [];
  const check = (item, value, progress = false) => {
    try { api.checkPlan(pool, item, value); events.push('ok'); }
    catch (error) { assert.equal(error instanceof api.NoCoordinatorProgress, progress); events.push(error.message); }
  };
  check(task, report, true);
  check(task, { ...report, state: 'waiting', waitingOn: ['squad_id/one'] });
  check(task, { ...report, state: 'waiting', waitingOn: ['absent'] });
  const result = { ...report, result: { conclusion: 'met' } };
  check(member, result);
  check(task, result);
  const prompts = [api.coordinatorPrompt(pool, task)];
  member.state = 'running';
  member.attempt = { parked: true, waitSince: 5, updates: [{ state: 'waiting', summary: 'waiting' }] };
  prompts.push(api.coordinatorPrompt(pool, task, true));
  delete member.attempt;
  Object.assign(member, { batch: 2, question: 'why?', state: 'blocked', history: [{ report: { tasks: [{ key: 'x', resources: ['x'], phases: [{ name: 'one', brief: 'build', resources: ['x'] }] }] } }] });
  check(task, report, true);
  prompts.push(api.coordinatorPrompt(pool, task));
  assert.throws(() => api.requireAnswers(pool), api.NoCoordinatorProgress);
  for (let i = 0; i < 6; i++) {
    api.beginPass(pool, task);
    task.state = 'done';
    api.reconcileCoordinator(pool);
  }
  assert.equal(task.state, 'blocked');
  assert.match(task.question, /six times/);
  events.push(task.question);
  api.alertLead(pool, 'new question');
  assert.equal(pool.outbox.length, 1);
  events.push(pool.outbox[0].text);
  member.state = 'done';
  member.closed = 'fixed';
  delete member.question;
  delete task.question;
  task.state = 'done';
  task.history = [{ report: result }];
  api.reconcileCoordinator(pool);
  assert.equal(pool.state, 'done');
  assert.equal(pool.result, request.result);
  assert.equal(pool.result.evidence, report.evidence);
  events.push(pool.outbox.at(-1).text, api.missingConclusion(pool));
  console.log(JSON.stringify({ prompts, events, request }));
} finally { Date.now = before; }
