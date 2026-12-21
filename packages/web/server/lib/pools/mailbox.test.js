import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import { createDispatchOutboxStore } from '../node-self/outbox.js';
import { createPoolServer } from './server.js';
import { createPoolStore } from './store.js';
import { claim, create } from './queue.js';
import { receivePoolKnowledge } from './mailbox.js';
import { shownId } from './names.js';

it('routes a worker control call to its hub and refuses the same worker after its claim ends', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pool-mail-'));
  const machine = path.join(dir, 'machine');
  const settings = async () => ({ agentControlToolEnabled: true });
  const workflows = { shutdown() {} };
  const hub = createPoolServer(dir, {}, workflows, null, settings, () => {});
  const worker = createPoolServer(machine, {}, workflows, null, settings, () => {});
  const control = createOpenChamberControlService({ poolRuntime: worker });
  const store = createPoolStore(dir);
  const node = { id: 'aaaabbbbcccc', agents: true };
  const session = 'ses_worker';
  const pool = create('owner', dir, { goal: 'Find an answer', approvedModels: ['provider/approved'] });
  const task = claim(pool, new Map());
  task.attempt.sessionId = session;
  task.attempt.placed = { nodeId: node.id, name: 'machine', directory: `/nodes/${node.id}/repo` };
  store.transaction(save => save(pool));
  const route = { hub: 'hub', directory: '/repo', runId: pool.poolId, agentKey: task.key, requestId: task.attempt.fence };
  const receive = receivePoolKnowledge(hub.receive, hub, () => ({
    async call(_nodeId, request) {
      worker.mailbox.answer('other hub', { ...request.input, page: null });
      worker.mailbox.answer(route.hub, request.input);
    },
  }), async () => true);
  const outbox = createDispatchOutboxStore({
    dataDir: machine,
    onWrite: async () => {
      for (const entry of await outbox.list(route.hub)) await receive(entry, node);
    },
  });
  const unbind = worker.mailbox.bind(session, route, () => outbox);
  const publish = () => control.execute('squad.knowledge', { squadId: shownId(pool.poolId), squad: { knowledge: ['observed'] } }, '/repo', { contextSessionId: session });
  try {
    expect((await publish()).facts[0]).toMatchObject({ text: 'observed', source: task.key, sessionId: session });
    expect(store.latest(pool.poolId).newest).toBe(1);
    task.attempt.delivered = { turn: `${session}:`, outcome: { state: 'completed', text: '', errorMessage: '' } };
    store.transaction(save => save(pool));
    await expect(publish()).rejects.toThrow(/current squad answer/);
    unbind();
    await expect(publish()).rejects.toThrow(/owner or a current claim/);
  } finally {
    unbind();
    hub.shutdown();
    worker.shutdown();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
