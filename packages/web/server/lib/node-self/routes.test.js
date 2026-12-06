import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerOpenChamberControlRoutes } from '../openchamber-control/routes.js';
import { createDispatchOutboxStore } from './outbox.js';
import { createNodeStatusReader } from './status.js';
import { registerNodeSelfRoutes } from './routes.js';

const HUBS = { 'Bearer oc_client_a': { hub: 'hub-a-server-id-000000', hubLabel: 'Laptop' }, 'Bearer oc_client_b': { hub: 'hub-b-server-id-000000', hubLabel: 'Desktop' } };
const directories = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const hubOf = async (req) => HUBS[req.headers.authorization] ?? null;

const createApp = async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-node-self-'));
  directories.push(dataDir);
  const outbox = createDispatchOutboxStore({ dataDir });
  const writeSlotSetting = vi.fn(async () => undefined);
  const status = createNodeStatusReader({
    readServerId: async () => 'server', readName: () => 'machine', version: '1', platform: 'linux',
    readSlotSetting: async () => 1, machine: () => ({ cores: 2, totalMemoryBytes: 1 }),
    readSessionStates: () => ({}), readSessionParent: async () => null, readModels: async () => [],
  });
  const app = express();
  registerNodeSelfRoutes(app, {
    readStatus: async () => ({ slots: { total: 2, busy: 0, free: 2 } }),
    readProjects: async () => [],
    isActiveClientToken: async () => true,
    hubOf,
    outbox,
    writeSlotSetting,
    changeSlotClaim: async (hub, id, release) => release ? status.releaseSlot(hub, id) : status.claimSlot(hub, id),
  });
  return { app, outbox, writeSlotSetting, dataDir };
};

const result = (id, hub) => ({
  id, hub, recipient: { kind: 'session', sessionId: 'ses_parent' }, sessionId: 'ses_child', text: 'done', description: 'done',
  metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'completed' }, wake: true, at: new Date().toISOString(), acked: false,
});

describe('what a machine answers a hub about the results it holds', () => {
  it('lists and acknowledges only the calling hub\'s results, and refuses a caller that is not a hub', async () => {
    const { app, outbox } = await createApp();
    await outbox.write(result('msg_0000000000000000000001', 'hub-a-server-id-000000'));
    await outbox.write(result('msg_0000000000000000000002', 'hub-b-server-id-000000'));

    const listed = await request(app).get('/api/openchamber/node/outbox').set('authorization', 'Bearer oc_client_a').expect(200);
    expect(listed.body.entries.map((entry) => entry.id)).toEqual(['msg_0000000000000000000001']);

    await request(app).post('/api/openchamber/node/outbox/ack').set('authorization', 'Bearer oc_client_b').send({ ids: ['msg_0000000000000000000001'] }).expect(200, { acknowledged: 0 });
    await request(app).post('/api/openchamber/node/outbox/ack').set('authorization', 'Bearer oc_client_a').send({ ids: ['msg_0000000000000000000001'] }).expect(200, { acknowledged: 1 });
    expect(await outbox.list('hub-b-server-id-000000')).toHaveLength(1);

    await request(app).get('/api/openchamber/node/outbox').expect(403);
    await request(app).post('/api/openchamber/node/outbox/ack').set('authorization', 'Bearer oc_client_phone').send({ ids: [] }).expect(403);
  });

  it('sets its agent slots only for a hub and only to a whole number from 1 to 64', async () => {
    const { app, writeSlotSetting } = await createApp();
    await request(app).put('/api/openchamber/node/slots').send({ total: 3 }).expect(403);
    await request(app).put('/api/openchamber/node/slots').set('authorization', 'Bearer oc_client_a').send({ total: 0 }).expect(400);
    await request(app).put('/api/openchamber/node/slots').set('authorization', 'Bearer oc_client_a').send({ total: 3 }).expect(200);
    expect(writeSlotSetting).toHaveBeenCalledTimes(1);
    expect(writeSlotSetting).toHaveBeenCalledWith(3);
  });

  it('claims the last slot for only one draft and releases it only for the hub that holds it', async () => {
    const { app } = await createApp();
    const claim = (sessionId, hub, release = false) => request(app).post('/api/openchamber/node/slot-claim')
      .set('authorization', `Bearer oc_client_${hub}`).send({ sessionId, release });
    const first = 'ses_00000000001';
    const second = 'ses_00000000002';
    const answers = await Promise.all([claim(first, 'a'), claim(second, 'a')]);
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 409]);
    const winner = answers[0].status === 200 ? first : second;
    const loser = winner === first ? second : first;
    await claim(winner, 'b', true).expect(200);
    await claim(loser, 'a').expect(409);
    await claim(winner, 'a', true).expect(200);
    await claim(loser, 'a').expect(200);
  });

  it('serves pages bounded by UTF-8 bytes and ack count in insertion order', async () => {
    const { app, dataDir } = await createApp();
    const hub = HUBS['Bearer oc_client_a'].hub;
    const entries = Array.from({ length: 1003 }, (_, index) => ({
      ...result(`msg_${String(index).padStart(12, '0')}`, hub),
      text: index < 2 ? '🌒'.repeat(1_150_000) : 'done',
    }));
    await fs.writeFile(path.join(dataDir, 'dispatch-outbox.json'), JSON.stringify({ version: 1, entries }));
    let cursor = null;
    const sizes = [];
    const seen = [];
    do {
      const page = await request(app).get('/api/openchamber/node/outbox').query(cursor ? { after: cursor } : {})
        .set('authorization', 'Bearer oc_client_a').expect(200);
      expect(Buffer.byteLength(page.text)).toBeLessThan(8 * 1024 * 1024);
      const ids = page.body.entries.map(({ id }) => id);
      sizes.push(ids.length);
      seen.push(...ids);
      await request(app).post('/api/openchamber/node/outbox/ack').set('authorization', 'Bearer oc_client_a').send({ ids }).expect(200, { acknowledged: ids.length });
      cursor = page.body.next;
    } while (cursor);
    expect(sizes).toEqual([1, 1000, 2]);
    expect(seen).toEqual(entries.map(({ id }) => id));
  });
});

describe('the control route on a machine', () => {
  it('passes the hub that called it from its client record, and nothing for any other caller', async () => {
    const execute = vi.fn(async () => ({ ok: true }));
    const app = express();
    registerOpenChamberControlRoutes(app, { controlService: { execute, answerPage: vi.fn() }, hubCallerOf: hubOf });

    await request(app).post('/api/openchamber/control').set('authorization', 'Bearer oc_client_a').send({ action: 'session.create', input: { remoteOwner: { sessionId: 'ses_x', hub: 'forged' } } }).expect(200);
    await request(app).post('/api/openchamber/control').send({ action: 'session.create', input: {} }).expect(200);

    expect(execute.mock.calls[0][3]).toMatchObject({ hubCaller: { hub: 'hub-a-server-id-000000', hubLabel: 'Laptop' } });
    expect(execute.mock.calls[1][3]).not.toHaveProperty('hubCaller');
  });
});
