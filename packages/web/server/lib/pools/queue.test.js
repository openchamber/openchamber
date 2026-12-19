import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { createPoolRuntime } from './runtime.js';
import { claim, create, mutate, projection, remember, settle } from './queue.js';
import { createPoolStore } from './store.js';
import { knowledgeInput } from './contracts.js';

const goal = { goal: 'Inspect the release', approvedModels: ['provider/approved'] };

it('scopes the queue and evidence to one owner and retains machine routing after settlement', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-'));
  const store = createPoolStore(dir);
  try {
    const pool = create('owner', dir, { ...goal, tasks: [
      { key: 'build', brief: 'Build' }, { key: 'test', brief: 'Test', dependsOn: ['build'] },
    ] });
    const worker = claim(pool, new Set());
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
    const first = claim(pool, new Set());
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
    expect(recent.facts.map(f => f.text)).toEqual(knowledge.slice(-recent.facts.length));
    const next = claim(pool, new Set(), () => recent);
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
  const discovery = claim(pool, new Set());
  settle(pool, discovery, JSON.stringify({
    summary: 'Found two modules', tasks: [{ key: 'a', brief: 'First' }, { key: 'b', brief: 'Second' }],
  }));
  const first = claim(pool, new Set());
  settle(pool, first, JSON.stringify({ summary: 'Unclear', target: 'verify', question: 'Which version?' }));
  expect(pool.outbox).toEqual([]);
  expect(claim(pool, new Set()).key).toBe('b');
  const reviewer = claim(pool, new Set());
  expect(reviewer.role).toBe('verify');
  settle(pool, reviewer, JSON.stringify({ summary: 'Version 3', evidence: ['manifest'] }));
  expect(claim(pool, new Set()).attempt.prompt).toContain('Version 3');
});

it('rejects a delayed reply from the previous attempt on the same machine', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-'));
  const store = createPoolStore(dir);
  const runtime = createPoolRuntime({ dataDir: dir, local: {}, machines: () => null, changed: () => {} });
  try {
    const pool = create('owner', dir, goal);
    const task = claim(pool, new Set());
    const old = task.attempt.fence;
    settle(pool, task, '', 'Choose a target');
    mutate(pool, 'pool.answer', { key: task.key, answer: 'Use the same machine' });
    const { attempt } = claim(pool, new Set());
    attempt.placed = { nodeId: 'a1b2c3d4e5f6', name: 'worker', directory: '/nodes/a1b2c3d4e5f6/project' };
    attempt.sessionId = 'ses_worker';
    store.transaction(save => save(pool));
    const turn = { runId: pool.poolId, agentKey: task.key, nodeId: attempt.placed.nodeId, turn: 'ses_worker:',
      outcome: { state: 'completed', text: 'answer', errorMessage: '' } };
    expect(await runtime.receiveAgentTurn({ ...turn, requestId: old })).toBe(false);
    expect(store.get(pool.poolId).tasks[0].attempt.delivered).toBeUndefined();
    expect(await runtime.receiveAgentTurn({ ...turn, requestId: attempt.fence })).toBe(true);
    expect(store.get(pool.poolId).tasks[0].attempt.delivered.outcome).toEqual(turn.outcome);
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
    const { attempt } = claim(pool, new Set());
    first.transaction(save => save(pool));
    expect(() => second.transaction(save => {
      const draft = second.get(pool.poolId);
      remember(draft, ['Uncommitted']);
      save(draft);
      mutate(draft, 'pool.enqueue', { tasks: [{ key: 'bad', brief: 'Cycle', dependsOn: ['bad'] }] });
    })).toThrow(/Circular/);
    first.close();
    const restored = second.get(pool.poolId);
    expect(second.plans()).toMatchObject([{ id: pool.poolId, workers: [{ fence: attempt.fence, resources: ['checkout'] }] }]);
    expect(second.details('owner', pool.poolId).revision).toBe(restored.revision);
    expect(second.latest(pool.poolId).facts).toEqual([]);
    expect(restored.tasks[0].attempt.fence).toBe(attempt.fence);
    expect(claim(restored, new Set(restored.tasks[0].resources))).toBeUndefined();
    expect(projection(restored).running).toBe(1);
    expect(() => mutate(restored, 'pool.configure', { roles: [{ name: 'execute', model: 'other/model' }] })).toThrow(/not approved/);
  } finally {
    first.close();
    second.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
