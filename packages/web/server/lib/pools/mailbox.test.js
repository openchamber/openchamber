import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import { createDispatchOutboxStore } from '../node-self/outbox.js';
import { createPoolServer } from './server.js';
import { createPoolStore } from './store.js';
import { claim, create } from './queue.js';
import { createPoolMailbox, receivePoolKnowledge } from './mailbox.js';
import { machineAgentRequestSchema } from '../workflows/machine-agents.js';
import { attachMachineAgentPort } from '../nodes/workflow-agents.js';
import { shownId } from './names.js';

it('routes a remote coordinator by its claim and resolves a peer only under the same lead', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'squad-peer-'));
  const store = createPoolStore(dir);
  const hub = createPoolServer(dir, {}, { shutdown() {} }, null, async () => ({ agentControlToolEnabled: true }), () => {});
  const worker = createPoolMailbox(async () => {}, async () => true);
  const squad = (owner, title) => create(owner, dir, { goal: title, title, authority: 'Build', approvedModels: ['provider/approved'] });
  const source = squad('lead', 'Source');
  const peer = squad('lead', 'Peer');
  const foreign = squad('other', 'Peer');
  const task = claim(source, new Map());
  const node = { id: 'aaaabbbbcccc', agents: true };
  const session = 'ses_coordinator';
  Object.assign(task.attempt, { sessionId: session, admitted: true, placed: { nodeId: node.id, name: 'machine', directory: '/repo' } });
  store.transaction(save => [source, peer, foreign].forEach(p => save(p)));
  const route = { coordinator: true, hub: 'hub', directory: '/repo', runId: source.poolId, agentKey: task.key, requestId: task.attempt.fence };
  const receive = receivePoolKnowledge(hub.receive, hub, () => ({
    async call(_, request) { worker.answer(route.hub, request.input); },
  }), async () => true);
  const unbind = worker.bind(session, route, () => ({ write: entry => receive(entry, node), ack: async () => {} }));
  const send = ref => worker.exchange(session, ref, { text: 'Need build' }, 'squad.message', route.requestId);
  attachMachineAgentPort({ requireCoordinator: async () => {}, drain() {} });
  try {
    await expect(send(foreign.poolId)).rejects.toThrow(/^No other squad of your team is /);
    await expect(send('Peer')).resolves.toMatchObject({ peer: { squadId: shownId(peer.poolId) } });
    expect(store.get(foreign.poolId).messages).toEqual([]);
    expect(store.get(peer.poolId).messages[0].peer.title).toBe('Source');
    store.transaction(save => save(squad('lead', 'Peer')));
    await expect(send('Peer')).rejects.toThrow(/^2 squads of your team are titled "Peer"\. Use the ID /);
  } finally {
    unbind();
    attachMachineAgentPort(null);
    hub.shutdown();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('routes a worker control call to its hub and refuses the same worker after its claim ends', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-mail-'));
  const machine = path.join(dir, 'machine');
  const settings = async () => ({ agentControlToolEnabled: true });
  const workflows = { shutdown() {} };
  const hub = createPoolServer(dir, {}, workflows, null, settings, () => {});
  const worker = createPoolServer(machine, { runningJobs: async () => [{ id: 'sh_test' }] }, workflows, null, settings, () => {});
  const control = createOpenChamberControlService({ poolRuntime: worker });
  const store = createPoolStore(dir);
  const node = { id: 'aaaabbbbcccc', agents: true };
  const session = 'ses_worker';
  const pool = create('owner', dir, { goal: 'Find an answer', approvedModels: ['provider/approved'], tasks: [
    { key: 'audit', brief: 'Read evidence' },
    { key: 'label', brief: 'Use a pill', dependsOn: ['audit'] },
    { key: 'checks', brief: 'Check PIN removal' },
  ] });
  const evidence = Array.from({ length: 18 }, (_, index) => `${index} ${'x'.repeat(7200)}`);
  Object.assign(pool.tasks[2], { state: 'done', summary: 'PIN removed', evidence });
  const task = claim(pool, new Map());
  task.attempt.sessionId = session;
  task.attempt.admitted = true;
  task.attempt.placed = { nodeId: node.id, name: 'machine', directory: `/nodes/${node.id}/repo` };
  store.transaction(save => save(pool));
  const route = { hub: 'hub', directory: '/repo', runId: pool.poolId, agentKey: task.key, requestId: task.attempt.fence };
  const receive = receivePoolKnowledge(hub.receive, hub, () => ({
    async call(_nodeId, request) {
      worker.mailbox.answer('other hub', { ...request.input, page: null });
      worker.mailbox.answer(route.hub, machineAgentRequestSchema.parse(request).input);
    },
  }), async () => true);
  const outbox = createDispatchOutboxStore({
    dataDir: machine,
    onWrite: async () => {
      for (const entry of await outbox.list(route.hub)) {
        await receive(entry, node);
        await outbox.ack(route.hub, [entry.id]);
      }
    },
  });
  const unbind = worker.mailbox.bind(session, route, () => outbox);
  attachMachineAgentPort({
    drain() {},
    async call(_nodeId, request) {
      if (request.action === 'workflow-agent.usage') return { gone: false, read: null };
      if (request.action === 'workflow-agent.attach') return { armed: true };
      throw new Error(`Unexpected machine action: ${request.action}`);
    },
  });
  const publish = () => control.execute('squad.knowledge', { squadId: shownId(pool.poolId), squad: { knowledge: ['observed'] } }, '/repo', { contextSessionId: session, contextPoolFence: route.requestId });
  try {
    const call = (action, squad = {}, contextPoolFence = route.requestId) => control.execute(action,
      { squad }, '/repo', { contextSessionId: session, contextPoolFence });
    await expect(call('squad.status', {}, 'stale')).rejects.toThrow(/current claim/);
    await expect(call('squad.configure', { limit: 5 })).rejects.toThrow();
    const result = await call('squad.result');
    expect(result.tasks[0]).toMatchObject({ key: task.key, brief: task.brief });
    expect(result.tasks[2].evidence).toEqual(evidence);
    expect((await call('squad.status')).tasks[2]).not.toHaveProperty('evidence');
    expect((await call('squad.result', { key: 'checks' })).tasks[0].evidence).toEqual(evidence);
    const first = await call('squad.result', { limit: 2 });
    expect(first).toMatchObject({ keys: ['audit', 'label', 'checks'], hasMore: true, after: 2 });
    expect((await call('squad.result', { after: first.after })).tasks[0].evidence).toEqual(evidence);
    await expect(call('squad.messages')).resolves.toMatchObject({ messages: [] });
    await expect(call('squad.message', { to: { group: 'related' }, text: 'Replace PIN with a pill' })).resolves.toMatchObject({ recipients: ['label'] });
    expect((await call('squad.messages')).messages[0].text).toBe('Replace PIN with a pill');
    const report = { squadId: pool.poolId, poolFence: route.requestId, poolReportId: 'call-1',
      squad: { state: 'progress', summary: 'Read the evidence', evidence: ['Passed'] } };
    for (let i = 0; i < 2; i++) await expect(worker.executeAction('report.send', report, session)).resolves.toEqual({ accepted: true });
    expect(store.get(pool.poolId).tasks[0].attempt.updates).toMatchObject([{ evidence: ['Passed'] }]);
    await worker.executeAction('report.send', { ...report, poolReportId: 'call-wait', squad: {
      state: 'waiting', summary: 'Running tests', waitingOn: ['sh_test'],
    } }, session);
    await worker.recordLocalOutput(pool.poolId, session, 'sh_test', 1234);
    await vi.waitFor(() => expect(store.get(pool.poolId).tasks[0].attempt.lastOutputAt).toBe(1234));
    await worker.mailbox.observe(session, 'job');
    await vi.waitFor(() => expect(store.get(pool.poolId).tasks[0].attempt.jobRunning).toBe(true));
    await worker.mailbox.observe(session, 'active');
    await vi.waitFor(() => expect(store.get(pool.poolId).tasks[0].attempt.idleSince).toBeUndefined());
    await expect(worker.executeAction('report.send', { ...report, poolReportId: 'call-cycle', squad: {
      state: 'waiting', summary: 'Need label', waitingOn: ['label'],
    } }, session)).rejects.toThrow('is itself waiting for your task');
    await worker.executeAction('report.send', { ...report, poolReportId: 'call-park', squad: {
      state: 'waiting', summary: 'Need a message', waitOver: true,
    } }, session);
    await worker.mailbox.observe(session, 'idle');
    await vi.waitFor(() => expect(store.get(pool.poolId).tasks[0].attempt.parked).toBe(true));
    hub.recordOutput(pool.poolId, session, 'sh_test', 9999, { nodeId: node.id, key: task.key, fence: 'old' });
    expect(store.get(pool.poolId).tasks[0].attempt.lastOutputAt).toBeUndefined();
    expect((await publish()).facts[0]).toMatchObject({ text: 'observed', source: task.key, sessionId: session });
    expect(store.latest(pool.poolId).newest).toBe(1);
    const final = { ...report, poolReportId: 'call-2', squad: { state: 'done', summary: 'Read the evidence',
      artifacts: [{ kind: 'test', label: 'Test', text: 'Passed' }] } };
    await expect(worker.executeAction('report.send', final, session)).resolves.toEqual({ accepted: true });
    expect(store.get(pool.poolId).tasks[0].attempt.report.artifacts).toMatchObject([{ label: 'Test', size: 6 }]);
    task.attempt.delivered = { turn: `${session}:`, outcome: { state: 'completed', text: '', errorMessage: '' } };
    store.transaction(save => save(pool));
    await expect(publish()).rejects.toThrow(/current squad answer/);
    unbind();
    await expect(publish()).rejects.toThrow(/owner or a current claim/);
  } finally {
    unbind();
    hub.shutdown();
    attachMachineAgentPort(null);
    worker.shutdown();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('keeps a report until hub acknowledgement and withholds staged evidence when file sharing is revoked', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'squad-outbox-'));
  const outbox = createDispatchOutboxStore({ dataDir: dir });
  const mailbox = createPoolMailbox(async () => {}, async () => true);
  const unbind = mailbox.bind('worker', { hub: 'hub', runId: 'pool_1', agentKey: 'test', requestId: 'fence', directory: '/repo' }, () => outbox);
  const send = () => mailbox.exchange('worker', 'pool_1', { summary: 'Done', state: 'done',
    artifacts: [{ kind: 'test', text: 'test transcript', label: 'Test' }] }, 'report.send', 'fence', 'call-1');
  try {
    const request = send();
    const [entry] = await outbox.list('hub');
    expect(entry.metadata.outcome).toMatchObject({ reportId: 'call-1', captured: [Buffer.from('test transcript').toString('base64')] });
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    await expect(send()).rejects.toThrow(/administrator/);
    expect(JSON.stringify(await outbox.page('hub', null))).not.toContain('test transcript');
    expect((await outbox.page('hub', null)).entries[0].metadata.outcome.captured).toBeUndefined();
    vi.unstubAllEnvs();
    unbind();
    await expect(request).rejects.toThrow(/current squad answer/);
    expect((await outbox.page('hub', null)).entries).toHaveLength(1);
    await outbox.ack('hub', [entry.id]);
    expect(await fs.readFile(path.join(dir, 'dispatch-outbox.json'), 'utf8')).not.toContain(entry.metadata.outcome.captured[0]);
    await expect(outbox.write({ ...entry, id: 'msg_aaaaaaaa', text: 'x'.repeat(8 * 1024 * 1024) })).rejects.toThrow(/too large/);
  } finally {
    vi.unstubAllEnvs();
    unbind();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('reconciles a transient 409 and rejects a persistent 409 on remote mailbox worker notices', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const calls = [];
  let persistent = false;
  const mailbox = createPoolMailbox(async (_session, message) => {
    calls.push(message.id);
    if (persistent || calls.length === 1) throw Object.assign(new Error('conflict'), { status: 409 });
  }, async () => true);
  const route = { hub: 'hub', runId: 'pool_1', agentKey: 'ui', requestId: 'fence', directory: '/repo' };
  const unbind = mailbox.bind('ses_worker', route, () => null);
  const notice = { runId: 'pool_1', agentKey: 'ui', sessionId: 'ses_worker', fence: 'fence', directory: '/repo', id: 'msg_000000000001notice01', kind: 'message', text: 'Hello' };
  try {
    await mailbox.notice('hub', notice);
    expect(calls).toEqual(['msg_000000000001notice01', 'msg_000000000001notice01']);

    persistent = true;
    await expect(mailbox.notice('hub', { ...notice, id: 'msg_000000000002notice02' })).rejects.toMatchObject({ status: 409 });
    expect(calls.slice(2)).toEqual(['msg_000000000002notice02', 'msg_000000000002notice02']);
    expect(warn).toHaveBeenCalled();
  } finally {
    warn.mockRestore();
    unbind();
  }
});
