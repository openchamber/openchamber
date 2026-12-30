import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openOrchestrator } from '../orchestrator/database.js';
import { captureArtifacts } from './artifacts.js';
import { sendMessage } from './messaging.js';
import { claim, create, remember } from './queue.js';
import { createPoolStore } from './store.js';
import { createPoolRuntime } from './runtime.js';

const model = 'provider/approved';
const goal = { title: 'Release', goal: 'Test release', approvedModels: [model] };
let dir;
let store;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'squad-store-'));
  store = createPoolStore(dir);
});

afterEach(async () => {
  store.close();
  await rm(dir, { recursive: true, force: true });
});

it('recovers readable titles from old bodies, summaries, queue rows and individual details', () => {
  const pool = create('owner', dir, { goal: 'Transfer projects between machines; preserve history.', approvedModels: [model], tasks: [
    { key: 'move', brief: 'Task 1: move: Transfer the project files, preserving permissions.' },
    { key: 'test', brief: 'Check transfer results.', title: 'Verify project history' },
  ] });
  store.transaction(save => save(pool));
  const db = openOrchestrator(dir);
  try {
    db.run(`UPDATE pools SET body=json_remove(body,'$.title','$.tasks[0].title'), summary=json_remove(summary,'$.title')`);
    db.run(`UPDATE pool_schedule SET plan=json_set(plan,'$.version',4), queue=json_set(queue,'$[0].title','Task 1')`);
  } finally { db.close(); }
  const titles = ['Transfer the project files', 'Verify project history'];
  expect(store.owned('owner', true)[0].title).toBe('Transfer projects between machines');
  expect(store.get(pool.poolId).tasks.map(t => t.title)).toEqual(titles);
  expect(store.details('owner', pool.poolId).tasks.map(t => t.title)).toEqual(titles);
  expect(store.details('owner', pool.poolId, 'move').title).toBe(titles[0]);
});

it('derives task titles without ids, numbered labels or cut words', () => {
  const pool = create('owner', dir, { ...goal, tasks: [
    { key: 'check', title: 'check', brief: 'ses_ab12 Перевірити перенесення проєкту. Додати звіт.' },
    { key: 'b', title: 'taSK12', brief: 'Build a portable package for the desktop application including documentation.' },
    { key: 'c', title: ' ', brief: 'Check Node.js support!' },
  ] });
  expect(pool.tasks.map(t => t.title)).toEqual(['Перевірити перенесення проєкту', 'Build a portable package for the desktop application', 'Check Node.js support']);
});

it('recovers dependencies and spend from the body of a squad with an older queue index', async () => {
  const fixture = JSON.parse(await readFile(new URL('./stored-pool.fixture.json', import.meta.url), 'utf8'));
  const { id, owner } = fixture.pools[0];
  const db = openOrchestrator(dir);
  try {
    for (const [table, rows] of Object.entries(fixture)) for (const row of rows) {
      const columns = Object.keys(row);
      db.run(`INSERT INTO ${table}(${columns}) VALUES(${columns.map(() => '?')})`, Object.values(row));
    }
  } finally { db.close(); }
  expect(store.owned(owner)[0].poolId).toBe(id);
  expect(store.owned(owner, true)[0]).toMatchObject({ updatedAt: expect.any(Number), issues: expect.any(Number) });
  expect(store.plans()[0].workers[0].resources).toEqual(['checkout']);
  const queue = store.details(owner, id, undefined, 'verify');
  expect(queue.tasks[0].spent.missing).toBe(true);
  expect(queue.tasks[2].dependsOn).toEqual(['build']);
  expect(queue.details.dependsOn).toEqual(['build']);
  expect(store.details(owner, id, undefined, undefined, undefined, true).messages).toEqual([]);
});

it('reads legacy task times through a version 2 queue without inventing attempt history', () => {
  const pool = create('owner', dir, { ...goal, tasks: [
    { key: 'pin', brief: 'Check PIN' }, { key: 'retry', brief: 'Retry' },
  ] });
  Object.assign(pool.tasks[0], { state: 'done', attempts: 1, startedAt: 1000, finishedAt: 138052 });
  Object.assign(pool.tasks[1], { state: 'done', attempts: 3, startedAt: 2000, finishedAt: 4000 });
  store.transaction(save => save(pool));
  const db = openOrchestrator(dir);
  try {
    db.run(`UPDATE pool_schedule SET plan=json_set(plan,'$.version',2),
      queue=json_remove(queue,'$[0].startedAt','$[0].finishedAt','$[0].attempts','$[1].startedAt','$[1].finishedAt','$[1].attempts')`);
  } finally { db.close(); }
  const { tasks } = store.details('owner', pool.poolId);
  expect(tasks[0]).toMatchObject({ startedAt: 1000, finishedAt: 138052, attempts: 1 });
  expect(tasks[1]).toMatchObject({ startedAt: 2000, finishedAt: 4000, attempts: 3 });
  expect(tasks.every(task => !task.intervals)).toBe(true);
  expect(store.details('owner', pool.poolId, 'pin').history).toBeUndefined();
});

it('rebuilds version 3 queues with scheduler dependencies while preserving declared inputs', () => {
  const pool = create('owner', dir, { ...goal, tasks: [
    { key: 'build', brief: 'Build' }, { key: 'test', brief: 'Verify', verifies: 'build' },
    { key: 'ship', brief: 'Ship', dependsOn: ['build'] },
  ] });
  store.transaction(save => save(pool));
  const db = openOrchestrator(dir);
  try {
    db.run(`UPDATE pool_schedule SET plan=json_set(plan,'$.version',3),
      queue=json_remove(queue,'$[0].dependencies','$[1].dependencies','$[2].dependencies')`);
  } finally { db.close(); }
  const { tasks, details } = store.details('owner', pool.poolId, undefined, 'ship');
  expect(tasks[1]).toMatchObject({ dependsOn: [], dependencies: ['build'] });
  expect(tasks[2]).toMatchObject({ dependsOn: ['build'], dependencies: ['build', 'test'] });
  expect(details.dependsOn).toEqual(['build']);
});

it.each(['result', 'pass', 'accepted'])('keeps verification in the queue for the %s condition', condition => {
  const pool = create('owner', dir, { ...goal, tasks: [
    { key: 'build', brief: 'Build' }, { key: 'test', brief: 'Verify', verifies: 'build' },
    { key: 'audit', brief: 'Audit' },
    { key: 'ship', brief: 'Ship', dependsOn: ['build', 'audit'], dependencyConditions: { build: condition, audit: condition } },
  ] });
  Object.assign(pool.tasks[0], { state: 'done', accepted: false, outcome: 'pass' });
  Object.assign(pool.tasks[2], { state: 'done', accepted: false, outcome: 'fail' });
  store.transaction(save => save(pool));
  const { tasks } = store.details('owner', pool.poolId);
  expect(tasks[3]).toMatchObject({
    dependsOn: ['build', 'audit'], dependencies: ['build', 'audit', 'test'],
    dependencyConditions: { build: condition, audit: condition },
    waiting: condition === 'result' ? ['build', 'test'] : ['build', 'audit', 'test'],
  });
});

it('keeps reports private to task details and waits for a passing verifier', () => {
  const pool = create('owner', dir, { ...goal, tasks: [
    { key: 'build', brief: 'Build' }, { key: 'test', title: 'Tests', brief: 'Verify', verifies: 'build' },
    { key: 'ship', brief: 'Ship', dependsOn: ['build'] },
  ] });
  const [build, test] = pool.tasks;
  Object.assign(build, { state: 'done', accepted: true, outcome: 'pass' });
  const spent = { cost: 1, tokens: 45, missing: false };
  const interval = { attempt: 1, worker: 'qa', model, spent, startedAt: 1, finishedAt: 2, outcome: 'fail' };
  const findings = [{ id: 'bug', title: 'Crash', detail: 'Failed at startup' }];
  const report = { findings, outcome: 'fail', summary: 'Test failed', evidence: ['trace'] };
  const decisions = [{ at: 3, by: 'owner', reason: 'Needs fixes', attempt: 1, action: 'reject' }];
  const followUp = { squadId: 'squad_original', key: 'test', attempt: 1, findingId: 'bug' };
  build.followUp = followUp;
  Object.assign(test, { ...report, state: 'done', attempts: 1, spent, accepted: false, decisions,
    reworks: 1, reason: 'Fix crash',
    history: [{ ...interval, report: { ...report, knowledge: ['private'] } }] });
  store.transaction(save => save(pool));
  store.close();
  expect(store.owned('owner')[0]).toMatchObject({ title: 'Release', accepted: 1, issues: 1, outcome: 'fail', summary: 'Test failed' });
  expect(store.owned('owner')[0].followUps).toEqual([{ key: 'build', title: 'Build', followUp }]);
  const { tasks, details } = store.details('owner', pool.poolId, undefined, 'test');
  expect(tasks[2].waiting).toEqual(['test']);
  expect(tasks[1]).toMatchObject({ title: 'Tests', worker: 'qa', verifies: 'build', accepted: false, spent, outcome: 'fail' });
  expect(tasks[1].intervals).toEqual([interval]);
  expect(tasks[1]).toMatchObject({ reworks: 1, reason: 'Fix crash' });
  expect(tasks[1]).not.toHaveProperty('findings');
  expect(details).toMatchObject({ findings, decisions, history: [{ ...interval, report }] });
  expect(details.history[0].report).not.toHaveProperty('knowledge');
});

it('plans phase reservations and delivers messages and new facts', () => {
  const pool = create('owner', dir, { ...goal, tasks: [
    { key: 'build', brief: 'Build', phases: [{ name: 'compile', brief: 'Compile', resources: ['cpu'] }] },
    { key: 'plain', brief: 'Read' },
  ] });
  const item = claim(pool, new Map());
  Object.assign(item.attempt, { admitted: true, sessionId: 'worker' });
  const sent = Array.from({ length: 21 }, (_, i) => sendMessage(pool, { to: { task: 'build' }, text: `Check log ${i}` }));
  store.transaction(save => save(pool));
  expect(store.plans()[0]).toMatchObject({ ready: true, delivery: true, workers: [{ resources: ['cpu'] }] });
  expect(store.details('owner', pool.poolId).tasks[0].intervals).toMatchObject([{ phase: 'compile', sessionId: 'worker' }]);
  const messages = owner => store.details(owner, pool.poolId, undefined, undefined, undefined, true);
  expect(store.details('owner', pool.poolId).messageCount).toBe(sent.length);
  expect(messages('owner')).toEqual({ sessionId: 'owner', poolId: pool.poolId, revision: pool.revision, messages: sent });
  expect(() => messages('other')).toThrow(/not found/);
  for (const message of pool.messages) message.pending = [];
  remember(pool, ['New fact', 'New fact']);
  store.transaction(save => save(pool));
  expect(store.details('owner', pool.poolId).messageCount).toBe(sent.length);
  expect(store.get(pool.poolId).knowledgeNewest).toBe(1);
  expect(store.plans()[0].delivery).toBe(true);
  item.attempt.knowledgeAfter = 1;
  store.transaction(save => save(pool));
  expect(store.plans()[0].delivery).toBe(false);
});

it('commits artifact bytes with the report and scopes reads to its owner and task', () => {
  const pool = create('owner', dir, goal);
  const task = pool.tasks[0];
  const inputs = [{ kind: 'test', label: 'Output', text: 'passed' }];
  const captured = captureArtifacts('claim', inputs);
  const write = save => {
    task.artifacts = store.saveArtifacts(pool.poolId, task.key, inputs, captured);
    save(pool);
  };
  expect(() => store.transaction(save => { write(save); throw new Error('rollback'); })).toThrow('rollback');
  const db = openOrchestrator(dir);
  try {
    expect(db.all('SELECT id FROM pool_artifacts')).toEqual([]);
  } finally { db.close(); }
  store.transaction(write);
  store.close();
  const [meta] = store.details('owner', pool.poolId, task.key).artifacts;
  const read = (owner, key) => store.details(owner, pool.poolId, key, undefined, meta.id);
  expect(read('owner', task.key)).toMatchObject({ id: meta.id, base64: captured[0] });
  expect(() => read('other', task.key)).toThrow(/not found/);
  expect(() => read('owner', 'other')).toThrow(/not found/);
  const update = { state: 'progress', summary: 'Tests ran', evidence: ['Run 1'], artifacts: [meta], knowledge: ['private'] };
  const interval = { attempt: 1, model, updates: [update] };
  delete task.artifacts;
  task.history = [interval, { attempt: 2, model, updates: [{ state: 'waiting', summary: 'Retesting', waitingFor: 'Build' }],
    report: { summary: 'Done', evidence: ['Final log'] } }];
  store.transaction(save => save(pool));
  const details = store.details('owner', pool.poolId, task.key);
  expect(details.artifacts).toBeUndefined();
  expect(details.updates).toBeUndefined();
  expect(details.history[0].artifacts).toBeUndefined();
  expect(details.history[0].updates).toMatchObject([{ state: 'progress', summary: 'Tests ran', evidence: ['Run 1'], artifacts: [meta] }]);
  expect(details.history[0].updates[0]).not.toHaveProperty('knowledge');
  expect(details.history[1].updates).toMatchObject([{ state: 'waiting', summary: 'Retesting', waitingFor: 'Build' }]);
  expect(details.history[1].report).toMatchObject({ summary: 'Done', evidence: ['Final log'] });
  expect(JSON.stringify(details).split(meta.id)).toHaveLength(2);
  delete task.history;
  claim(pool, new Map()).attempt.updates = [update];
  store.transaction(save => save(pool));
  const current = store.details('owner', pool.poolId, task.key);
  expect(current.artifacts).toBeUndefined();
  expect(current.updates[0].artifacts).toEqual([meta]);
  expect(read('owner', task.key).base64).toBe(captured[0]);
  expect(current.updates[0].summary).toBe('Tests ran');
  expect(current.updates[0]).not.toHaveProperty('knowledge');
});

it('reads a squad saved with area maps, budgets and landing, and runs a task stopped at its budget again', () => {
  const pool = create('owner', dir, { ...goal, tasks: [{ key: 'build', brief: 'Build' }] });
  claim(pool);
  store.transaction(save => save(pool));
  const db = openOrchestrator(dir);
  try {
    db.run(`UPDATE pools SET body=json_set(body,'$.tasks[0].area',json('["ui"]'),'$.tasks[0].budget',json('{"tokens":5}'),
      '$.tasks[0].overBudget',2,'$.tasks[0].landing',json('{"id":"l","open":true}'),
      '$.tasks[0].attempt.warnedAt',1,'$.tasks[0].attempt.resolution',json('{"decision":"limit","reason":"Spent"}'))`);
  } finally { db.close(); }
  const reopened = createPoolStore(dir);
  try {
    const [task] = reopened.get(pool.poolId).tasks;
    expect(task.attempt.resolution).toEqual({ decision: 'retry', reason: 'Spent' });
    for (const field of ['area', 'budget', 'overBudget', 'landing']) expect(task).not.toHaveProperty(field);
    expect(reopened.active()).toHaveLength(1);
    expect(reopened.details('owner', pool.poolId, undefined, 'build').details.key).toBe('build');
  } finally { reopened.close(); }
});

it('keeps readable squads on the board when one stored record cannot be read', () => {
  const good = create('owner', dir, { goal: 'Ship the installer', approvedModels: [model], tasks: [{ key: 'pack', brief: 'Pack it.' }] });
  const broken = create('owner', dir, { goal: 'Move the settings', approvedModels: [model], tasks: [{ key: 'move', brief: 'Move it.' }] });
  store.transaction(save => { save(good); save(broken); });
  const db = openOrchestrator(dir);
  try { db.run(`UPDATE pools SET body=json_set(body,'$.limit',99) WHERE id=?`, [broken.poolId]); } finally { db.close(); }
  const runtime = createPoolRuntime({ dataDir: dir, changed() {}, machines: () => null, local: {} });
  try {
    const read = runtime.squads('owner');
    expect(read.squads.map(({ pool }) => pool.poolId)).toEqual([good.poolId]);
    expect(read.unread).toEqual(['Move the settings']);
  } finally { runtime.shutdown(); }
});
