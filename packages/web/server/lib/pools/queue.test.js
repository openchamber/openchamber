import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { createPoolRuntime } from './runtime.js';
import { claim, create, heldResources, mutate, projection, remember, settle } from './queue.js';
import { poolDemand } from './review.js';
import { createPoolStore } from './store.js';
import { knowledgeInput } from './contracts.js';
import { openOrchestrator } from '../orchestrator/database.js';
import { createWorkflowAgentSessions } from '../workflows/agent-session.js';
import { POOL_REPORT, createFakeOpenCode } from '../workflows/agent-session.test-support.js';

const goal = { goal: 'Inspect the release', approvedModels: ['provider/approved'] };

it('keeps omitted fields on an attempted verifier and updates only inherited models', () => {
  const pool = create('owner', '/project', { ...goal, tasks: [
    { key: 'a', brief: 'Author' }, { key: 'b', brief: 'Check', role: 'verify', resources: ['cli'], verifies: 'a' },
  ] });
  pool.tasks[1].attempts = 1;
  mutate(pool, 'squad.configure', { tasks: [{ key: 'b', brief: 'New check' }], approvedModels: ['provider/new'] });
  expect(pool.tasks[1]).toMatchObject({ role: 'verify', verifies: 'a', resources: ['cli'], brief: 'New check' });
  expect(pool.roles.every(r => r.model === 'provider/new')).toBe(true);
});

it('scopes the queue and evidence to one owner and retains machine routing after settlement', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-'));
  const store = createPoolStore(dir);
  try {
    const pool = create('owner', dir, { ...goal, tasks: [
      { key: 'build', brief: 'Build' }, { key: 'test', brief: 'Test', dependsOn: ['build'] },
    ] });
    const worker = claim(pool, new Map());
    worker.attempt.sessionId = 'ses_remote';
    worker.attempt.placed = { name: 'Linux', nodeId: 'node1', directory: '/private' };
    store.transaction(save => save(pool));
    expect(() => store.details('other', pool.poolId)).toThrow(/not found/);
    expect(() => store.details('other', pool.poolId, 'build')).toThrow(/not found/);
    const active = store.details('owner', pool.poolId);
    expect(active.tasks[1].waiting).toEqual(['build']);
    expect(active.tasks[0]).not.toHaveProperty('attempt');
    settle(pool, worker, JSON.stringify({ summary: 'Built', evidence: ['artifact'], knowledge: ['private note'] }));
    store.transaction(save => save(pool));
    store.close();
    const queue = store.details('owner', pool.poolId);
    expect(queue.tasks[0]).toMatchObject({ machineId: 'node1', machine: 'Linux', sessionId: 'ses_remote', state: 'done' });
    expect(queue.tasks[1].waiting).toEqual([]);
    expect(queue.tasks[0]).not.toHaveProperty('evidence');
    expect(queue).not.toHaveProperty('knowledge');
    expect(store.details('owner', pool.poolId, 'build')).toMatchObject({ summary: 'Built', evidence: ['artifact'] });
    const combined = store.details('owner', pool.poolId, undefined, 'build');
    expect(combined.tasks).toEqual(queue.tasks);
    expect(combined.details).toEqual(store.details('owner', pool.poolId, 'build'));
    expect(combined.revision).toEqual(combined.details.revision);
    expect(store.details('owner', pool.poolId, undefined, 'gone').details).toBeUndefined();
    expect(() => store.details('other', pool.poolId, undefined, 'build')).toThrow(/not found/);
    expect(store.owned('owner')[0]).not.toHaveProperty('tasks');
  } finally {
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('keeps complete facts past 512, preserves first provenance and pages from the last returned fact', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-'));
  const store = createPoolStore(dir);
  try {
    const pool = create('owner', dir, { ...goal, tasks: [{ key: 'first', brief: 'Publish' }, { key: 'next', brief: 'Read' }] });
    const first = claim(pool, new Map());
    first.attempt.sessionId = 'ses_first';
    remember(pool, Array.from({ length: 512 }, (_, i) => `Release ${i}`));
    store.transaction(save => save(pool));
    const knowledge = Array.from({ length: 12 }, (_, i) => `Note ${i} ${'x'.repeat(7800)}`);
    settle(pool, first, JSON.stringify({ summary: 'Published', knowledge: ['Release 1', ...knowledge], evidence: ['notes'] }));
    store.transaction(save => save(pool));
    store.close();
    const { poolId } = pool;
    const recent = store.latest(poolId);
    expect(recent.newest).toBe(524);
    expect(recent.facts.length).toBeGreaterThan(3);
    expect(recent.facts.map(f => f.text.slice(0, 800))).toEqual(knowledge.slice(-recent.facts.length).map(text => text.slice(0, 800)));
    expect(JSON.stringify(recent.facts).length).toBeLessThan(5100);
    const next = claim(pool, new Map(), () => recent);
    expect(next.attempt.prompt).toContain(JSON.stringify(recent));
    const one = store.page(poolId, knowledgeInput.parse({ query: 'FIRST', limit: 20 }));
    expect(one.hasMore).toBe(true);
    expect(one.after).toBe(one.facts.at(-1).id);
    const two = store.page(poolId, knowledgeInput.parse({ query: 'FIRST', limit: 20, after: one.after }));
    expect([...one.facts, ...two.facts].map(f => f.text)).toEqual(knowledge);
    expect(one.facts[0]).toMatchObject({ sessionId: 'ses_first', attempt: 1, source: 'first' });
    expect(store.page(poolId, knowledgeInput.parse({ query: 'release 1' })).facts[0]).toMatchObject({ id: 2, source: 'owner' });
    expect(store.page('other', knowledgeInput.parse({})).facts).toEqual([]);
  } finally {
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('takes over on the next ownership check if the other server shuts down without an OpenCode reconnect', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-'));
  const store = createPoolStore(dir);
  const pool = create('owner', dir, goal);
  pool.pid = process.ppid;
  store.transaction(save => save(pool));
  vi.useFakeTimers();
  const runtime = createPoolRuntime({
    dataDir: dir, local: {}, machines: () => null, enabled: async () => false, changed: () => {},
  });
  try {
    runtime.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.get(pool.poolId).pid).toBe(process.ppid);
    delete pool.pid;
    store.transaction(save => save(pool));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.get(pool.poolId).pid).toBe(process.pid);
  } finally {
    runtime.shutdown();
    vi.useRealTimers();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('commits discoveries before completion and routes a question to one role while the rest can run', () => {
  const pool = create('owner', '/project', goal);
  const discovery = claim(pool, new Map());
  settle(pool, discovery, JSON.stringify({
    summary: 'Found two modules', tasks: [{ key: 'a', brief: 'First' }, { key: 'b', brief: 'Second' }],
  }));
  const first = claim(pool, new Map());
  settle(pool, first, JSON.stringify({ summary: 'Unclear', target: 'verify', question: 'Which version?' }));
  expect(pool.outbox).toEqual([]);
  expect(claim(pool, new Map()).key).toBe('b');
  const reviewer = claim(pool, new Map());
  expect(reviewer.role).toBe('verify');
  settle(pool, reviewer, JSON.stringify({ summary: 'Version 3', evidence: ['manifest'] }));
  expect(claim(pool, new Map()).attempt.prompt).toContain('Version 3');
});

it('rejects a delayed reply from the previous attempt on the same machine', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-'));
  const store = createPoolStore(dir);
  const runtime = createPoolRuntime({ dataDir: dir, local: {}, machines: () => null, changed: () => {} });
  try {
    const pool = create('owner', dir, goal);
    const task = claim(pool, new Map());
    const old = task.attempt.fence;
    settle(pool, task, '', 'Choose a target');
    mutate(pool, 'squad.answer', { key: task.key, answer: 'Use the same machine' });
    const { attempt } = claim(pool, new Map());
    attempt.placed = { nodeId: 'a1b2c3d4e5f6', name: 'worker', directory: '/nodes/a1b2c3d4e5f6/project' };
    attempt.sessionId = 'ses_worker';
    store.transaction(save => save(pool));
    const turn = { runId: pool.poolId, agentKey: task.key, nodeId: attempt.placed.nodeId, turn: 'ses_worker:',
      outcome: { state: 'completed', text: 'answer', errorMessage: '' },
      usage: { model: 'provider/approved', usage: { cost: 0.5, input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 } } };
    expect(await runtime.receiveAgentTurn({ ...turn, requestId: old })).toBe(false);
    expect(store.get(pool.poolId).tasks[0].attempt.delivered).toBeUndefined();
    expect(await runtime.receiveAgentTurn({ ...turn, requestId: attempt.fence })).toBe(true);
    expect(store.get(pool.poolId).tasks[0].attempt.delivered).toMatchObject({ outcome: turn.outcome, usage: turn.usage.usage });
  } finally {
    runtime.shutdown();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('keeps a committed reservation and model across reload and rolls back a rejected dependency batch', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-'));
  const first = createPoolStore(dir);
  const second = createPoolStore(dir);
  try {
    const pool = create('owner', dir, { ...goal, tasks: [
      { key: 'a', brief: 'First', resources: ['checkout'] },
      { key: 'b', brief: 'Second', resources: ['checkout'] },
    ] });
    const { attempt } = claim(pool, new Map());
    first.transaction(save => save(pool));
    expect(() => second.transaction(save => {
      const draft = second.get(pool.poolId);
      remember(draft, ['Uncommitted']);
      save(draft);
      mutate(draft, 'squad.enqueue', { tasks: [{ key: 'bad', brief: 'Cycle', dependsOn: ['bad'] }] });
    })).toThrow(/Circular/);
    first.close();
    const restored = second.get(pool.poolId);
    expect(second.plans()).toMatchObject([{ id: pool.poolId, workers: [{ fence: attempt.fence, resources: ['checkout'] }] }]);
    expect(second.details('owner', pool.poolId).revision).toBe(restored.revision);
    expect(second.latest(pool.poolId).facts).toEqual([]);
    expect(restored.tasks[0].attempt.fence).toBe(attempt.fence);
    expect(claim(restored, new Map([["checkout", { poolId: pool.poolId, key: "a" }]]))).toBeUndefined();
    expect(projection(restored).running).toBe(0);
    expect(() => mutate(restored, 'squad.configure', { roles: [{ name: 'execute', model: 'other/model' }] })).toThrow(/not approved/);
  } finally {
    first.close();
    second.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

const usage = (cost, input) => ({ cost, input, output: 1, reasoning: 1, cacheRead: 1, cacheWrite: 1 });
const reported = JSON.stringify({ summary: 'Done', evidence: ['proof'] });

it('keeps the first claim, the latest queueing and the spend of every attempt across requeues', () => {
  vi.useFakeTimers({ now: 1000 });
  try {
    const pool = create('owner', '/project', { ...goal, tasks: [{ key: 'a', brief: 'First' }, { key: 'b', brief: 'Second' }] });
    const [a, b] = pool.tasks;
    expect(a.queuedAt).toBe(1000);
    vi.setSystemTime(2000);
    claim(pool, new Map());
    expect(a).toMatchObject({ startedAt: 2000, attempt: { claimedAt: 2000 } });
    a.attempt.sessionId = 'ses_1';
    vi.setSystemTime(3000);
    remember(pool, ['A fact'], a);
    expect(a.attempt.progressAt).toBe(3000);
    vi.setSystemTime(4000);
    settle(pool, a, '', 'Which version?', usage(0.5, 10));
    expect(a).toMatchObject({ state: 'blocked', finishedAt: 4000, spent: { tokens: 14, cost: 0.5, missing: false } });
    vi.setSystemTime(5000);
    mutate(pool, 'squad.answer', { key: 'a', answer: 'Version 3' });
    expect(a).toMatchObject({ queuedAt: 5000, startedAt: 2000 });
    expect(a.finishedAt).toBeUndefined();
    claim(pool, new Map()).attempt.sessionId = 'ses_2';
    vi.setSystemTime(6000);
    settle(pool, a, JSON.stringify({ summary: 'Unclear', target: 'verify', question: 'Which tag?' }), undefined, usage(0.25, 20));
    expect(a).toMatchObject({ state: 'queued', queuedAt: 6000, startedAt: 2000, spent: { tokens: 38, cost: 0.75, missing: false } });
    expect(a.finishedAt).toBeUndefined();
    claim(pool, new Map()).attempt.sessionId = 'ses_b';
    settle(pool, b, reported, undefined, null);
    expect(b).toMatchObject({ state: 'done', spent: { tokens: 0, cost: 0, missing: true } });
    vi.setSystemTime(7000);
    mutate(pool, 'squad.stop');
    expect(a).toMatchObject({ state: 'cancelled', finishedAt: 7000 });
    expect(b.finishedAt).toBe(6000);
  } finally {
    vi.useRealTimers();
  }
});

it('frees a resource held in another pool and loads a pool saved before times and spend existed', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-'));
  const store = createPoolStore(dir);
  try {
    const holder = create('someone', dir, { ...goal, tasks: [{ key: 'migrate', brief: 'Migrate', resources: ['db'] }] });
    const waiter = create('owner', dir, { ...goal, tasks: [{ key: 'seed', brief: 'Seed', resources: ['db'] }] });
    const running = claim(holder, new Map());
    store.transaction(save => { save(holder); save(waiter); });
    const held = () => heldResources(store.plans());
    expect(held().get('db')).toEqual({ poolId: holder.poolId, key: 'migrate' });
    expect(claim(store.get(waiter.poolId), held())).toBeUndefined();
    expect(poolDemand(openOrchestrator(dir), 'owner', waiter.poolId, waiter.revision).ready).toBe(0);
    settle(holder, running, reported);
    store.transaction(save => save(holder));
    expect(claim(store.get(waiter.poolId), held()).key).toBe('seed');

    const old = JSON.parse(JSON.stringify(waiter));
    for (const task of old.tasks) delete task.queuedAt;
    const db = openOrchestrator(dir);
    db.run('UPDATE pools SET body=? WHERE id=?', [JSON.stringify(old), waiter.poolId]);
    db.close();
    expect(store.get(waiter.poolId).tasks[0]).toMatchObject({ key: 'seed', state: 'queued' });
  } finally {
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

const runLocalPool = async (check) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-'));
  const opencode = createFakeOpenCode();
  const local = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5 });
  const runtime = createPoolRuntime({
    dataDir: dir, local, machines: () => null, enabled: async () => true, changed: () => {},
    postSynthetic: async () => {}, ownerDirectory: async () => dir,
  });
  try {
    const { squadId } = await runtime.executeAction('squad.create', { squad: { ...goal, tasks: [{ key: 'a', brief: 'Test', resources: ['checkout'] }] } }, 'ses_owner');
    await vi.waitFor(() => expect(opencode.state.prompts).toBe(1));
    const send = (squad, poolReportId) => runtime.executeAction('report.send', {
      squadId, poolFence: opencode.state.metadata.openchamber.poolFence, poolReportId, squad,
    }, 'ses_worker');
    await check({ opencode, send, open: (owner) => runtime.openStatuses(owner), act: (action) => runtime.executeAction(action, { squadId }, 'ses_owner') });
  } finally {
    runtime.shutdown();
    local.stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
};

it.each([[false, { tokens: 120, cost: 0.5, missing: false }], [true, { tokens: 0, cost: 0, missing: true }]])(
  'settles a local worker with its spend, usage read failed=%s', (usageFails, spent) => runLocalPool(async ({ opencode, act, send }) => {
    opencode.state.usageFails = usageFails;
    const report = { state: 'done', ...JSON.parse(POOL_REPORT) };
    await send(report, 'call_1');
    await send(report, 'call_1');
    expect(await act('squad.status')).toMatchObject({ running: 1, done: 0 });
    opencode.reportTurn();
    await vi.waitFor(async () => expect((await act('squad.status')).tasks[0]).toMatchObject({ state: 'done', spent }));
  }));

it('holds the claim and its resources while the worker waits for its command, until the pool stops', () => runLocalPool(async ({ opencode, open, act }) => {
  opencode.state.jobs = [opencode.job()];
  opencode.endTurn('Waiting for the tests');
  await opencode.turnHeld();
  expect(await act('squad.status')).toMatchObject({ running: 0, limit: 8, tasks: [{ state: 'running', resources: ['checkout'] }] });
  expect(open('ses_owner')).toMatchObject([{ running: 0, limit: 8 }]);
  expect(open('ses_other')).toEqual([]);
  Object.assign(opencode.state, { cancelFails: true, removeFails: true });
  await act('squad.stop');
  await vi.waitFor(() => expect(opencode.state.removed.length).toBeGreaterThan(1));
  expect(await act('squad.status')).toMatchObject({ state: 'stopping', running: 0 });
  opencode.state.cancelFails = false;
  await vi.waitFor(async () => expect(await act('squad.status')).toMatchObject({ state: 'stopped', tasks: [{ state: 'cancelled' }] }));
  expect(open('ses_owner')).toEqual([]);
  expect(opencode.state.interrupts).toBeGreaterThan(0);
}));

it('recovers a squad outbox wake from a genuine 409 ID conflict by rotating and persisting a fresh outbox note id', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-409-'));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const opencode = createFakeOpenCode();
  const local = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5 });
  const posted = [];
  let conflictingId = null;
  const runtime = createPoolRuntime({
    dataDir: dir, local, machines: () => null, enabled: async () => true, changed: () => {},
    postSynthetic: async (_session, body) => {
      posted.push(body.id);
      conflictingId ??= body.id;
      if (body.id === conflictingId) throw Object.assign(new Error('conflict'), { status: 409 });
    },
    ownerDirectory: async () => dir,
  });
  try {
    await runtime.executeAction('squad.create', { squad: { ...goal, tasks: [{ key: 'a', brief: 'Test' }] } }, 'ses_owner');
    await vi.waitFor(() => expect(opencode.state.prompts).toBe(1));
    opencode.endTurn(POOL_REPORT);
    await vi.waitFor(() => expect(posted).toHaveLength(3));
    expect(posted.slice(0, 2)).toEqual([conflictingId, conflictingId]);
    expect(posted[2]).not.toBe(conflictingId);
    expect(warn).toHaveBeenCalled();
  } finally {
    warn.mockRestore();
    runtime.shutdown();
    local.stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('starts no second post of a squad note while its replacement id is still being sent', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-409-'));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const store = createPoolStore(dir);
  const pool = create('ses_owner', dir, goal);
  settle(pool, claim(pool, new Map()), '', 'Which version?');
  expect(pool.outbox).toHaveLength(1);
  const [{ id: conflictingId }] = pool.outbox;
  store.transaction(save => save(pool));
  const posted = [];
  const replacement = Promise.withResolvers();
  const enabled = vi.fn(async () => false);
  const runtime = createPoolRuntime({
    dataDir: dir, local: {}, machines: () => null, enabled, changed: () => {},
    postSynthetic: async (_session, body) => {
      posted.push(body.id);
      if (body.id === conflictingId) throw Object.assign(new Error('conflict'), { status: 409 });
      await replacement.promise;
    },
  });
  try {
    runtime.wake();
    await vi.waitFor(() => expect(posted).toHaveLength(3));
    expect(store.get(pool.poolId).outbox.map(note => note.id)).toEqual([posted[2]]);
    runtime.wake();
    await vi.waitFor(() => expect(enabled).toHaveBeenCalledTimes(2));
    await enabled.mock.results[1].value;
    expect(posted).toHaveLength(3);
    replacement.resolve();
    await vi.waitFor(() => expect(store.get(pool.poolId).outbox).toEqual([]));
    expect(posted).toHaveLength(3);
  } finally {
    warn.mockRestore();
    runtime.shutdown();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
