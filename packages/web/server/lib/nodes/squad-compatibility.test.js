import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { NODE_CAPABILITIES } from '../node-self/status.js';
import { createWorkflowAgentRouter, machineAgentRequestSchema } from '../workflows/machine-agents.js';
import { createPoolRuntime } from '../pools/runtime.js';
import { createPoolStore } from '../pools/store.js';
import { createWorkerAccess } from '../pools/worker-access.js';
import { shownId } from '../pools/names.js';
import { claim, create } from '../pools/queue.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { createMachineAgentPort } from './workflow-agents.js';

const old = { id: 'a1b2c3d4e5f6', name: 'Older', agents: true, auto: true };
const current = { ...old, id: 'b1b2c3d4e5f6', name: 'Updated' };
const project = { directory: '/repo', identity: 'project' };
const directory = `/nodes/${current.id}/repo`;
const input = { runId: 'pool_example', requestId: 'request', agentKey: 'audit', directory: '/repo',
  text: 'Inspect', title: 'Inspect', signal: new AbortController().signal, onSession() {},
  readDelivered: () => ({ state: 'completed', text: '', errorMessage: '' }) };

function paired({ downgrade = false, v1 = false, oldCoordinator = false } = {}) {
  const sent = [];
  const placed = [];
  const nodes = [old, current, { ...current, id: 'c1b2c3d4e5f6', agents: false }];
  const supported = new Set([current.id]);
  const legacy = oldCoordinator ? ['node.hub.v1', 'node.squad.v1', 'node.squad.coordinator.v1', 'node.squad.coordinator.v2'] : v1 ? ['node.hub.v1', 'node.squad.v1'] : ['node.hub.v1'];
  const status = id => ({ slots: { busy: id === current.id ? 4 : 0, free: id === current.id ? 1 : 5, total: 5 }, capabilities: supported.has(id) ? NODE_CAPABILITIES : legacy });
  const host = { known: async () => nodes, isBlocked: () => false, liveOf: id => ({
    reach: 'online', route: 'direct', projects: [project], status: status(id), checkedAt: Date.now(),
  }) };
  const port = createMachineAgentPort({
    host, localName: () => 'Local', drain() {},
    askStatus: async id => status(id),
    delegation: {
      resolveNodeForAgents: async ref => nodes.find(n => n.id === ref || n.name === ref),
      callerIdentity: async () => project.identity, projectsOf: async () => [project], matchingFolders: folders => folders,
      callJson: async (id, { body }) => {
        sent.push({ id, body });
        if (downgrade && !machineAgentRequestSchema.safeParse(body).success) {
          throw new OpenChamberControlError('Unknown action', 400, { code: 'invalid_request' });
        }
        if (body.action === 'workflow-agent.usage') return { gone: false, read: null };
        return { sessionId: 'ses_worker', afterIdleId: null };
      },
    },
  });
  const router = createWorkflowAgentRouter({ local: {}, machines: () => port });
  const start = (target, extra) => router.start({ ...input, target, onPlaced: p => placed.push(p), ...extra });
  return { router, start, supported, sent, placed, port };
}

it('refuses a new automatic role and blocks a saved one before dispatch', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'squad-target-'));
  const store = createPoolStore(dir);
  const { port, sent } = paired();
  const runtime = createPoolRuntime({ dataDir: dir, local: {}, machines: () => port, enabled: async () => true,
    ownerDirectory: async () => dir, postSynthetic: async () => {}, changed() {} });
  try {
    const role = { name: 'execute', model: 'provider/model', target: { kind: 'auto' } };
    const squad = { goal: 'Inspect', approvedModels: [role.model], tasks: [{ key: 'inspect', brief: 'Inspect' }] };
    await expect(runtime.executeAction('squad.create', { squad: { ...squad, roles: [role] } }, 'owner'))
      .rejects.toThrow(/Automatic machine choice is not available to agents/);
    const pool = create('owner', dir, squad);
    pool.roles.find(r => r.name === role.name).target = role.target;
    store.transaction(save => save(pool));
    runtime.wake();
    await vi.waitFor(() => expect(store.get(pool.poolId).tasks[0].question).toMatch(/Automatic machine choice.*squad.configure/));
    expect(sent).toEqual([]);
  } finally {
    runtime.shutdown();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it.each(['receiver', 'sender', 'downgrade', 'finished', 'question', 'supported'])('checks the running coordinator before a peer delivery: %s', async side => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'squad-peer-version-'));
  const store = createPoolStore(dir);
  const { port, sent, supported } = paired({ oldCoordinator: true });
  const access = createWorkerAccess({ store, machines: () => port, enabled: async () => true, changed() {}, wake() {} });
  const make = title => create('lead', dir, { title, goal: title, authority: 'Build', approvedModels: ['provider/model'] });
  const a = make('A');
  const b = make('B');
  const remote = { nodeId: current.id, name: current.name, directory };
  const sender = claim(a, new Map());
  const receiver = claim(b, new Map());
  Object.assign(sender.attempt, { sessionId: 'ses_a', admitted: true, placed: side === 'sender' ? remote : undefined });
  Object.assign(receiver.attempt, { sessionId: 'ses_b', admitted: true, placed: side !== 'sender' ? remote : undefined });
  store.transaction(save => { save(a); save(b); });
  const name = side === 'sender' ? 'A' : 'B';
  try {
    if (side !== 'sender' && side !== 'receiver') {
      await access.workerAction('ses_a', a.poolId, 'squad.message', { peer: 'B', text: 'Need build' }, undefined, sender.attempt.fence);
      if (side !== 'supported') supported.clear();
      const source = store.get(a.poolId);
      if (side === 'finished') {
        source.state = 'done';
        source.tasks[0].state = 'done';
        delete source.tasks[0].attempt;
        source.result = source.requests[0].result = { conclusion: 'met', summary: 'Done', evidence: ['ok'], source: 'coordinator', at: Date.now() };
      }
      if (side === 'question') source.tasks[0].question = 'Which branch?';
      store.transaction(save => save(source));
      access.flush(store.get(b.poolId));
      await vi.waitFor(() => expect(store.get(b.poolId).messages[0].pending).toEqual([]));
      const saved = store.get(a.poolId);
      expect(saved.outbox).toHaveLength(side === 'supported' ? 0 : 1);
      expect(sent).toHaveLength(side === 'supported' ? 1 : 0);
      if (side !== 'supported') {
        expect(saved.outbox[0].text).toContain('which needs an OpenChamber update before squads can message it: Need build.');
        expect(store.get(b.poolId).messages[0].peer.answered).not.toBe(true);
        expect(saved.messages[0].to).toEqual({ agent: 'lead' });
        if (side === 'question') expect(saved.tasks[0].question).toBe('Which branch?');
        if (side === 'finished') expect(saved.state).toBe('done');
        if (side === 'downgrade') expect(saved.tasks[0].question).toContain('Need build');
        else expect(saved.outbox[0].key).toBeUndefined();
      }
      return;
    }
    supported.clear();
    for (let i = 0; i < 2; i++) {
      const result = await access.workerAction('ses_a', a.poolId, 'squad.message', { peer: 'B', text: 'Need build' },
        side === 'sender' ? { nodeId: current.id, key: sender.key, fence: sender.attempt.fence } : undefined, sender.attempt.fence);
      expect(result).toBe(`The coordinator of "${name}" runs on Updated, which needs an OpenChamber update; your request went to the lead.`);
    }
    const notes = store.get(a.poolId).outbox;
    expect(notes).toHaveLength(1);
    if (side === 'receiver') expect(notes[0].text).toContain(`Squad "A" needs something from "B", whose coordinator runs on Updated, which needs an OpenChamber update before squads can message it: Need build. Pass it on with squad.message {squadId:"${shownId(b.poolId)}", text}, or answer "A" with squad.answer.`);
    expect(store.get(b.poolId).messages).toEqual([]);
    expect(sent).toEqual([]);
    await access.workerAction('lead', b.poolId, 'squad.message', { text: 'Need build' });
    if (side === 'receiver') {
      access.flush(store.get(b.poolId));
      await vi.waitFor(() => expect(sent[0]?.body.action).toBe('workflow-agent.pool-notice'));
    }
  } finally {
    access.shutdown();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('keeps members on machines with coordinator waiting but no peer messaging', async () => {
  const { start, sent } = paired({ oldCoordinator: true });
  const target = { kind: 'node', node: old.name };
  await start(target);
  await expect(start(target, { agentKey: 'coordinator', coordinator: true })).rejects.toThrow(/Update OpenChamber on Older/);
  expect(sent).toHaveLength(1);
});

it('keeps v1 members but requires coordinator reports for planning and resuming', async () => {
  const { port, sent, start, router, supported } = paired({ v1: true });
  await start({ kind: 'node', node: old.name });
  expect(sent[0].id).toBe(old.id);
  await start({ kind: 'node', node: current.name }, { agentKey: 'coordinator', coordinator: true });
  expect(sent[1].id).toBe(current.id);
  expect(sent[1].body.action).toBe('node.squad.coordinator.v3');
  supported.clear();
  await expect(router.followUp({ ...input, directory, sessionId: 'ses_worker', agentKey: 'coordinator', coordinator: true })).rejects.toThrow(/Update OpenChamber on Updated/);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'squad-compat-'));
  const runtime = createPoolRuntime({ dataDir: dir, local: {}, machines: () => port, enabled: async () => true,
    ownerDirectory: async () => directory, changed() {} });
  try {
    await expect(runtime.executeAction('squad.create', { squad: { outcome: 'Build', authority: 'Choose', approvedModels: ['provider/model'] } }, 'owner')).rejects.toThrow(/Update OpenChamber on Updated/);
  } finally {
    runtime.shutdown();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('skips an older machine with fewer running agents only for Squad', async () => {
  const { start, sent, placed } = paired();
  await start({ kind: 'node', node: current.name }, { readOnly: true });
  expect(placed.map(p => p.nodeId)).toEqual([current.id]);
  expect(sent[0].body).toMatchObject({ action: 'node.squad.v1', input: { action: 'workflow-agent.start', input: { readOnly: true } } });
  await start({ kind: 'node', node: old.name }, { runId: 'wf_regular' });
  expect(sent[1]).toMatchObject({ id: old.id, body: { action: 'workflow-agent.start' } });
});

it('refuses an explicit old machine before placement and allows it after an update', async () => {
  const { start, sent, placed, supported } = paired();
  const target = { kind: 'node', node: old.name };
  await expect(start(target)).rejects.toThrow(/Update OpenChamber on Older/);
  expect(placed).toEqual([]);
  expect(sent).toEqual([]);
  supported.add(old.id);
  await start(target);
  expect(sent.map(call => call.id)).toEqual([old.id]);
});

it('alerts the owner about a pinned old machine without starting an agent or reserving a start', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'squad-update-'));
  const { port, sent } = paired();
  const notes = [];
  const runtime = createPoolRuntime({ dataDir: dir, local: {}, machines: () => port, enabled: async () => true,
    ownerDirectory: async () => dir, postSynthetic: async (_, note) => { notes.push(note); }, changed() {} });
  try {
    const { squadId } = await runtime.executeAction('squad.create', { squad: {
      goal: 'Check', approvedModels: ['provider/model'], tasks: [{ key: 'inspect', brief: 'Inspect' }],
      roles: [{ name: 'execute', model: 'provider/model', target: { kind: 'node', node: old.name } }],
    } }, 'owner');
    await vi.waitFor(() => expect(notes).toHaveLength(1));
    expect(notes[0].text).toContain('Update OpenChamber on Older');
    expect(await runtime.executeAction('squad.status', { squadId }, 'owner')).toMatchObject({
      running: 0, blocked: 1, tasks: [{ state: 'blocked', question: expect.stringContaining('Update OpenChamber on Older') }],
    });
    expect(sent).toEqual([]);
  } finally {
    runtime.shutdown();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('checks saved placements and follow-ups again but can attach to a previously admitted turn', async () => {
  const { router, start, sent, supported } = paired();
  await start({ kind: 'node', node: current.name });
  supported.clear();
  const prior = { ...input, directory, sessionId: 'ses_worker', afterIdleId: null };
  await expect(router.followUp(prior)).rejects.toThrow(/Update OpenChamber on Updated/);
  await expect(start({ kind: 'node', node: current.name }, { placement: { nodeId: current.id, directory, name: current.name } })).rejects.toThrow(/Update OpenChamber on Updated/);
  await expect(start({ kind: 'node', node: current.name })).rejects.toThrow(/update OpenChamber/i);
  await router.attach(prior);
  expect(sent.map(call => call.body.action)).toEqual(['node.squad.v1', 'workflow-agent.attach']);
});

it('never retries with an ordinary start if the selected machine downgrades before admission', async () => {
  const { start, sent } = paired({ downgrade: true });
  await expect(start({ kind: 'node', node: current.name })).rejects.toThrow(/Update OpenChamber on Updated/);
  expect(sent.map(call => call.body.action)).toEqual(['node.squad.v1']);
});

it.each([true, false])('restores an admitted turn on an old machine with reportRequired=%s', async required => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'squad-version-'));
  const store = createPoolStore(dir);
  const { port, sent } = paired();
  const runtime = createPoolRuntime({ dataDir: dir, local: {}, machines: () => port, enabled: async () => true,
    ownerDirectory: async () => dir, postSynthetic: async () => {}, changed() {} });
  try {
    const pool = create('owner', dir, { goal: 'Check', approvedModels: ['provider/model'],
      roles: [{ name: 'execute', model: 'provider/model', target: { kind: 'node', node: old.name } }],
      tasks: [{ key: 'inspect', brief: 'Inspect' }] });
    const { attempt } = claim(pool, new Map());
    Object.assign(attempt, { admitted: true, sessionId: 'ses_old', placed: {
      nodeId: old.id, name: old.name, directory: `/nodes/${old.id}/repo`,
    } });
    if (required) attempt.reportRequired = true;
    store.transaction(save => save(pool));
    runtime.wake();
    await vi.waitFor(() => expect(sent.some(s => s.body.action === 'workflow-agent.attach')).toBe(true));
    await runtime.receiveAgentTurn({ runId: pool.poolId, requestId: attempt.fence, agentKey: 'inspect', nodeId: old.id,
      turn: 'ses_old:', outcome: { state: 'completed', text: JSON.stringify({ summary: 'Legacy', evidence: ['log'] }), errorMessage: '', idleId: 'idle1' } });
    await vi.waitFor(() => expect(store.get(pool.poolId).tasks[0].state).toBe(required ? 'blocked' : 'done'));
    const task = store.get(pool.poolId).tasks[0];
    if (required) expect(task.question).toMatch(/without submitting a final report/);
    else expect(task.summary).toBe('Legacy');
    expect(sent.every(s => ['workflow-agent.usage', 'workflow-agent.attach'].includes(s.body.action))).toBe(true);
  } finally {
    runtime.shutdown();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
