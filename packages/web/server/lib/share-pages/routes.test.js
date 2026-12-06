import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerReceivedPageRoutes, registerSharePageRoutes } from './routes.js';
import { createSharePagesRuntime } from './runtime.js';
import { parseShareRequest } from './share-input.js';
import { createSharePageStore } from './store.js';

const directories = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const createApp = async ({ available = true } = {}) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-share-routes-'));
  directories.push(dataDir);
  let counter = 0;
  const relay = {
    create: vi.fn(async (base) => {
      counter += 1;
      return { id: `id${counter}`, url: `${base}/p/id${counter}` };
    }),
    states: vi.fn(async (_base, ids) => ids.map((id) => ({ id, status: 'open', opens: [] }))),
    close: vi.fn(async (_base, id) => ({ id, status: 'cancelled', closed: true })),
  };
  let enabled = true;
  const runtime = createSharePagesRuntime({
    crypto,
    store: createSharePageStore({ fsPromises: fs, path, dataDir }),
    relay,
    postSynthetic: vi.fn(),
    isAvailable: () => available && enabled,
    isRelayBaseAllowed: () => available && enabled,
    resolveRelayBase: async () => 'https://share.test',
    setIntervalImpl: () => ({ unref() {} }),
  });
  await runtime.createGroup({ sessionId: 'ses_1', callId: 'call_1', title: 'Schema', share: parseShareRequest({ recipients: ['Yulia'], summary: 'Pick a schema' }) });
  const app = express();
  registerSharePageRoutes(app, runtime);
  return { app, relay, disable: () => { enabled = false; } };
};

const BASE = '/api/openchamber/sessions/ses_1/share-pages/call_1';

describe('share page routes', () => {
  it('serve the group, take the document, withdraw a link and give the preview, as the card expects', async () => {
    const { app } = await createApp();

    const before = await request(app).get(BASE).expect(200);
    expect(before.body).toMatchObject({ title: 'Schema', kind: 'questionnaire', expectAnswer: true, summary: 'Pick a schema', documentState: 'preparing' });
    expect(before.body.recipients[0]).toEqual({
      recipientId: 'r1', label: 'Yulia', delivery: 'link', email: null, contact: null, contactCode: null, confirm: null, status: 'preparing', link: null, pin: null, opens: [], answeredAt: null, answerSummary: null, error: null,
      expiresAt: expect.any(Number),
    });

    const uploaded = await request(app).post(`${BASE}/document`).send({ html: '<p>Pick</p>', title: 'Schema' }).expect(200);
    expect(uploaded.body.documentState).toBe('ready');
    expect(uploaded.body.recipients[0].link).toMatch(/^https:\/\/share\.test\/p\/id1#[A-Za-z0-9_-]{43}$/);
    expect(uploaded.body.recipients[0].pin).toMatch(/^\d{6}$/);
    await request(app).post(`${BASE}/document`).send({ html: '<p>Pick</p>' }).expect(409);

    expect((await request(app).get(`${BASE}/preview`).expect(200)).body).toEqual({ html: '<p>Pick</p>' });
    const cancelled = await request(app).post(`${BASE}/recipients/r1/cancel`).expect(200);
    expect(cancelled.body.recipients[0].status).toBe('cancelled');
  });

  it('take a contact choice for several pages only as a list of pages that all wait on that code', async () => {
    const { app } = await createApp();
    const contact = `${BASE}/recipients/r1/contact`;
    const choice = { action: 'compared', accountId: 'acc_1', root: 'root_1' };
    expect((await request(app).post(contact).send({ ...choice, also: 'call_2' })).status).toBe(400);
    expect((await request(app).post(contact).send({ ...choice, also: [{ callId: 'call_1', recipientId: 'r1' }] })).body).toMatchObject({ error: 'A page is listed twice' });
    const refused = await request(app).post(contact).send({ ...choice, also: [] });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('safety_code_changed');
  });

  it('answer 404 for an unknown call and 403 enterprise_mode when sharing is unavailable', async () => {
    const { app, disable, relay } = await createApp();
    await request(app).get('/api/openchamber/sessions/ses_1/share-pages/other').expect(404);
    disable();
    const refused = await request(app).post(`${BASE}/document`).send({ html: '<p>Pick</p>' }).expect(403);
    expect(refused.body.code).toBe('enterprise_mode');
    expect(relay.create).not.toHaveBeenCalled();
    // The card hides itself on this refusal.
    expect((await request(app).get(BASE).expect(403)).body.code).toBe('enterprise_mode');
  });

  it('keeps document fields unchecked and preserves missing-body and array errors', async () => {
    const { app } = await createApp();
    await request(app).post(`${BASE}/document`).expect(400, { error: 'html is required' });
    await request(app).post(`${BASE}/document`).send([]).expect(400, { error: 'html is required' });
    await request(app).post(`${BASE}/document`).send({ html: 42 }).expect(400, { error: 'html is required' });
    const uploaded = await request(app).post(`${BASE}/document`).send({ html: '<p>Pick</p>', title: 42, source: [] }).expect(200);
    expect(uploaded.body.title).toBe('Schema');
  });
});

describe('received page request fields', () => {
  it('passes unchecked fields and absent values to the runtime and rejects primitive JSON', async () => {
    const register = vi.fn(async () => ({ accepted: true }));
    const open = vi.fn(async () => ({ accepted: true }));
    const app = express();
    registerReceivedPageRoutes(app, { register, open });
    const received = '/api/openchamber/received-pages';

    await request(app).post(received).expect(200);
    await request(app).post(received).send([]).expect(200);
    await request(app).post(received).send({ url: { nested: true } }).expect(200);
    expect(register.mock.calls).toEqual([[undefined], [undefined], [{ nested: true }]]);

    await request(app).post(`${received}/rp_test/open`).send({ pin: ['123456'] }).expect(200);
    expect(open).toHaveBeenCalledWith('rp_test', ['123456']);
    await request(app).post(received).type('json').send('"link"').expect(400);
    expect(register).toHaveBeenCalledTimes(3);
  });
});
