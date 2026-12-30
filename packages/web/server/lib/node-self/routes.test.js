import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerOpenChamberControlRoutes } from '../openchamber-control/routes.js';
import { createDispatchOutboxStore } from './outbox.js';
import { registerHubAgentGate, registerNodeSelfRoutes } from './routes.js';
import { registerNodeWorkflowAgents } from './workflow-agents.js';

const HUBS = { 'Bearer oc_client_a': { hub: 'hub-a-server-id-000000', hubLabel: 'Laptop' }, 'Bearer oc_client_b': { hub: 'hub-b-server-id-000000', hubLabel: 'Desktop' } };
const directories = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const hubOf = async (req) => HUBS[req.headers.authorization] ?? null;

const createApp = async (agentsOff = async () => false) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-node-self-'));
  directories.push(dataDir);
  const outbox = createDispatchOutboxStore({ dataDir });
  const writeSlotSetting = vi.fn(async () => undefined);
  const writeIcon = vi.fn(async () => undefined);
  const app = express();
  registerHubAgentGate(app, agentsOff, express);
  registerNodeSelfRoutes(app, {
    readStatus: async () => ({ slots: { total: 2, busy: 0, free: 2 } }),
    readProjects: async () => [],
    readSidebar: async () => ({ sections: [], hiddenSections: [] }),
    chatsRoots: () => ['/srv/chats', '/home/me/.config/openchamber/chats', '/srv/chats'],
    isActiveClientToken: async () => true,
    hubOf,
    agentsOff,
    outbox,
    writeSlotSetting,
    writeIcon,
  });
  return { app, outbox, writeSlotSetting, writeIcon, dataDir };
};

it('only lets a paired hub set a known machine icon', async () => {
  const { app, writeIcon } = await createApp();
  const path = '/api/openchamber/node/icon';
  await request(app).put(path).send({ icon: 'linux' }).expect(403);
  await request(app).put(path).set('authorization', 'Bearer oc_client_a').send({ icon: 'auto' }).expect(400);
  await request(app).put(path).set('authorization', 'Bearer oc_client_a').send({ icon: 'linux' }).expect(200, { icon: 'linux' });
  expect(writeIcon.mock.calls).toEqual([['linux']]);
});

const result = (id, hub) => ({
  id, hub, recipient: { kind: 'session', sessionId: 'ses_parent' }, sessionId: 'ses_child', text: 'done', description: 'done',
  metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'completed' }, wake: true, at: new Date().toISOString(), acked: false,
});

describe('what a machine tells a hub about itself', () => {
  it('names its chats roots with its projects, so the hub window can place its chats', async () => {
    const { app } = await createApp();
    const answer = await request(app).get('/api/openchamber/node/projects').set('authorization', 'Bearer <redacted>').expect(200);
    expect(answer.body.chatsRoots).toContain('/srv/chats');
    expect(answer.body.chatsRoots).toContain('/home/me/.config/openchamber/chats');
    expect(new Set(answer.body.chatsRoots).size).toBe(answer.body.chatsRoots.length);
  });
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

  it('hands over the wait a waiting report carries', async () => {
    const { app, outbox } = await createApp();
    const wait = { since: 1, at: 2, minutes: 60, first: 20, reports: 2, waitingFor: 'the build', escalated: true };
    const entry = result('msg_0000000000000000000001', 'hub-a-server-id-000000');
    await outbox.write({ ...entry, metadata: { ...entry.metadata, status: 'waiting', wait } });
    const listed = await request(app).get('/api/openchamber/node/outbox').set('authorization', 'Bearer oc_client_a').expect(200);
    expect(listed.body.entries[0].metadata.wait).toEqual(wait);
  });

  it('sets its agent slots only for a hub and only to a whole number from 1 to 64', async () => {
    const { app, writeSlotSetting } = await createApp();
    await request(app).put('/api/openchamber/node/slots').send({ total: 3 }).expect(403);
    await request(app).put('/api/openchamber/node/slots').set('authorization', 'Bearer oc_client_a').send({ total: 0 }).expect(400);
    await request(app).put('/api/openchamber/node/slots').set('authorization', 'Bearer oc_client_a').send({ total: 3 }).expect(200);
    expect(writeSlotSetting).toHaveBeenCalledTimes(1);
    expect(writeSlotSetting).toHaveBeenCalledWith(3);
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

  it('admits only paired hubs and only the agent actions at the peer endpoint', async () => {
    const execute = vi.fn(async () => ({ tasks: [] }));
    const app = express();
    registerOpenChamberControlRoutes(app, { controlService: { execute }, hubCallerOf: hubOf });
    const peer = '/api/openchamber/node/agent-action';
    const call = (url, action, input = {}) => request(app).post(url).set('authorization', 'Bearer oc_client_a').send({ action, input });
    await call(peer, 'schedule.list', { projectId: 'repo' }).expect(200);
    await request(app).post(peer).send({ action: 'schedule.list' }).expect(403);
    await request(app).post('/api/openchamber/control').send({ action: 'schedule.run', input: { target: { kind: 'node', node: 'fixture' } } }).expect(403);
    await call(peer, 'secret.request').expect(403);
    await call('/api/openchamber/control', 'schedule.create').expect(403);
    await call(peer, 'schedule.run', { target: { kind: 'node', node: 'next' } }).expect(400);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe('a hub whose agents the owner of this machine turned off', () => {
  const setup = async () => {
    const off = new Set();
    const agentsOff = async (req) => off.has((await hubOf(req))?.hub);
    const server = await createApp(agentsOff);
    const sessions = { readUsage: vi.fn(async () => null), sessionGone: async () => false };
    registerNodeWorkflowAgents(server.app, { dataDir: server.dataDir, sessions, hubOf, agentsOff, outbox: () => server.outbox });
    return { ...server, off, sessions };
  };

  it('is refused on every agent route from the next request, alone, and gets them back when they are on again', async () => {
    const { app, off, sessions } = await setup();
    const execute = vi.fn(async () => ({ ok: true }));
    registerOpenChamberControlRoutes(app, { controlService: { execute }, hubCallerOf: hubOf });

    const asks = [
      ...['session.create', 'session.send', 'session.fork', 'session.status', 'session.messages', 'session.archive', 'models.search']
        .map((action) => ['post', '/api/openchamber/control', { action, input: {} }]),
      ...['projects.list', 'session.list', 'usage.read', 'models.list', 'schedule.create', 'session.markDone']
        .map((action) => ['post', '/api/openchamber/node/agent-action', { action, input: {} }]),
      ['post', '/API/OpenChamber/Control/', { action: 'session.create', input: {} }],
      ['post', '/api/openchamber/node/workflow-agent', { action: 'workflow-agent.usage', input: { directory: '/work', sessionId: 'ses_1' } }],
    ];
    const answers = async (token) => {
      const statuses = [];
      for (const [method, url, body] of asks) statuses.push(await request(app)[method](url).set('authorization', token).send(body));
      return statuses;
    };
    const statusesOf = async (token) => [...new Set((await answers(token)).map(({ status }) => status))];

    expect(await statusesOf('Bearer oc_client_a')).toEqual([200]);
    off.add(HUBS['Bearer oc_client_a'].hub);
    execute.mockClear();
    sessions.readUsage.mockClear();
    const refused = await answers('Bearer oc_client_a');
    for (const answer of refused) {
      expect(answer.status).toBe(403);
      expect(answer.body).toEqual({ code: 'refused_by_policy', error: expect.stringContaining('owner turned off agent tools and workflows') });
    }
    expect(execute).not.toHaveBeenCalled();
    expect(sessions.readUsage).not.toHaveBeenCalled();
    const leadAction = (route, action) => request(app).post(route).set('authorization', 'Bearer oc_client_a')
      .send({ action, input: { sessionId: 'ses_lead' } });
    for (const action of ['lead.overview', 'lead.readBrief', 'lead.readReview', 'lead.refreshOverview', 'lead.strategy', 'lead.poolDetails', 'lead.answer', 'lead.avatar', 'lead.boardView']) {
      await leadAction('/API/OpenChamber/Control/', action).expect(200);
    }
    await leadAction('/api/openchamber/control', 'lead.handover').expect(403);
    await leadAction('/api/openchamber/control', 'lead.digest').expect(403);
    await leadAction('/api/openchamber/control', 'lead.team').expect(403);
    await leadAction('/api/openchamber/node/agent-action', 'lead.answer').expect(403);
    expect(execute.mock.calls.map(([action]) => action)).toEqual([
      'lead.overview', 'lead.readBrief', 'lead.readReview', 'lead.refreshOverview', 'lead.strategy', 'lead.poolDetails', 'lead.answer', 'lead.avatar', 'lead.boardView',
    ]);
    await request(app).get('/api/openchamber/node/status').set('authorization', 'Bearer oc_client_a').expect(200);
    await request(app).get('/api/openchamber/node/projects').set('authorization', 'Bearer oc_client_a').expect(200);
    expect(await statusesOf('Bearer oc_client_b')).toEqual([200]);

    off.clear();
    expect(await statusesOf('Bearer oc_client_a')).toEqual([200]);
  });

  it('ends its workflow agents that already run as failed with the reason, and tells a waiting parent session why its child\'s answer does not come', async () => {
    const { app, outbox, off } = await setup();
    const { hub } = HUBS['Bearer oc_client_a'];
    const collected = async () => (await request(app).get('/api/openchamber/node/outbox').set('authorization', 'Bearer oc_client_a').expect(200)).body.entries;
    await outbox.write({ ...result('msg_0000000000000000000001', hub), text: 'the child answer', metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'completed', title: 'Child work' } });
    await outbox.write({
      ...result('msg_0000000000000000000002', hub), text: 'the answer', recipient: { kind: 'workflow-agent', runId: 'wf_run0000000001', agentKey: 'finished' },
      metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'completed', outcome: { turn: 'ses_child:', errorMessage: '', answer: { value: 'the answer' }, usage: null } },
    });

    off.add(hub);
    await request(app).post('/api/openchamber/node/workflow-agent').set('authorization', 'Bearer oc_client_a')
      .send({ action: 'workflow-agent.attach', input: { runId: 'wf_run0000000001', agentKey: 'running', directory: '/work', sessionId: 'ses_1', afterIdleId: null } })
      .expect(200, { armed: false });
    const ended = await collected();
    const [notice, ...turns] = ended;
    expect(notice).toMatchObject({
      id: 'msg_0000000000000000000001', recipient: { kind: 'session', sessionId: 'ses_parent' }, sessionId: 'ses_child', wake: true, final: true,
      metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'error', status: 'failed', title: 'Child work' },
    });
    expect(notice.text).toMatch(/^<openchamber-session sessionID="ses_child" state="error" status="failed" title="Child work">\n/);
    expect(notice.text).toContain('owner turned off agent tools and workflows');
    expect(turns.map(({ recipient, metadata }) => [recipient.agentKey, metadata.state, metadata.outcome.turn, metadata.outcome.errorMessage]))
      .toEqual([['finished', 'ses_child:'], ['running', 'ses_1:']].map(([key, turn]) => [key, 'error', turn, expect.stringContaining('owner turned off agent tools and workflows')]));
    expect(JSON.stringify(ended)).not.toContain('the answer');
    expect(JSON.stringify(ended)).not.toContain('the child answer');

    await request(app).post('/api/openchamber/node/outbox/ack').set('authorization', 'Bearer oc_client_a').send({ ids: ended.map(({ id }) => id) }).expect(200, { acknowledged: 3 });
    expect(await collected()).toEqual([]);
    off.clear();
    expect(await collected()).toEqual([]);
  });
});
