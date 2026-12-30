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

const createApp = async ({ available = true, restore } = {}) => {
  const dataDir = restore ?? await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-share-routes-'));
  if (!restore) directories.push(dataDir);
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
  if (restore) await runtime.start();
  else await runtime.createGroup({ sessionId: 'ses_1', callId: 'call_1', title: 'Schema', share: parseShareRequest({ recipients: ['Yulia'], summary: 'Pick a schema' }) });
  const app = express();
  registerSharePageRoutes(app, runtime);
  return { app, relay, runtime, dataDir, disable: () => { enabled = false; } };
};

const BASE = '/api/openchamber/sessions/ses_1/share-pages/call_1';
const SENT = '/api/openchamber/share-pages/sent';

describe('share page routes', () => {
  it('keeps dismissed recipients and the archived page across restarts, then waits again after resend', async () => {
    const { app, relay, runtime, dataDir } = await createApp();
    await request(app).post(`${BASE}/document`).send({ html: '<p>Review</p>' }).expect(200);
    relay.states.mockResolvedValueOnce([{ id: 'id1', status: 'expired', opens: [] }]);
    await runtime.poll();
    await request(app).post(`${BASE}/archive`).send({ archived: true }).expect(200);
    const recipient = `${BASE}/recipients/r1`;
    const [group] = await createSharePageStore({ fsPromises: fs, path, dataDir }).list();
    const temporary = path.join(dataDir, 'share-pages', `${group.id}.json.${process.pid}.tmp`);
    await fs.mkdir(temporary);
    await request(app).post(`${recipient}/dismiss`).expect(500);
    expect((await request(app).get(BASE)).body.recipients[0].dismissed).toBeFalsy();
    await fs.rmdir(temporary);
    const dismissed = (await request(app).post(`${recipient}/dismiss`).expect(200)).body;
    expect(dismissed.recipients[0]).toMatchObject({ status: 'expired', dismissed: true });
    const restarted = (await createApp({ restore: dataDir })).app;
    expect((await request(restarted).get(BASE).expect(200)).body).toEqual(dismissed);
    expect((await request(restarted).get(SENT)).body.pages[0]).toMatchObject({
      archivedAt: expect.any(Number), recipients: [{ status: 'expired' }],
    });
    expect((await request(restarted).get(`${BASE}/preview`)).body.html).toBe('<p>Review</p>');
    await request(restarted).post(`${BASE}/archive`).send({ archived: false }).expect(200);
    const resent = (await request(restarted).post(`${recipient}/resend`).expect(200)).body;
    expect(resent.recipients[0].status).toBe('open');
    expect(resent.recipients[0].dismissed).toBeFalsy();
    expect(resent.recipients[0].link).not.toBe(dismissed.recipients[0].link);
    const restored = (await createApp({ restore: dataDir })).app;
    expect((await request(restored).get(BASE)).body).toEqual(resent);
    expect((await request(restored).get(SENT)).body.pages[0].archivedAt).toBeNull();
  });

  it('serve the group, take the document, withdraw a link and give the preview, as the card expects', async () => {
    const { app } = await createApp();

    const before = await request(app).get(BASE).expect(200);
    expect(before.body).toMatchObject({ title: 'Schema', kind: 'questionnaire', expectAnswer: true, summary: 'Pick a schema', documentState: 'preparing' });
    expect(before.body.recipients[0]).toEqual({
      recipientId: 'r1', label: 'Yulia', delivery: 'link', email: null, status: 'preparing', link: null, pin: null, opens: [], answeredAt: null, answerSummary: null, error: null,
      expiresAt: expect.any(Number), sentAt: null, openedAt: null, delivered: null, answer: null,
    });

    const uploaded = await request(app).post(`${BASE}/document`).send({ html: '<p>Pick</p>', title: 'Schema' }).expect(200);
    expect(uploaded.body.documentState).toBe('ready');
    expect(uploaded.body.recipients[0].link).toMatch(/^https:\/\/share\.test\/p\/id1#[A-Za-z0-9_-]{43}$/);
    expect(uploaded.body.recipients[0].pin).toMatch(/^\d{6}$/);
    await request(app).post(`${BASE}/document`).send({ html: '<p>Pick</p>' }).expect(409);

    expect((await request(app).get(`${BASE}/preview`).expect(200)).body).toEqual({ html: '<p>Pick</p>' });
    const cancelled = await request(app).post(`${BASE}/recipients/r1/cancel`).expect(200);
    expect(cancelled.body.recipients[0].status).toBe('cancelled');
    const { pages } = (await request(app).get(SENT).expect(200)).body;
    expect(pages).toEqual([{
      sessionId: 'ses_1', callId: 'call_1', title: 'Schema', kind: 'questionnaire', expectAnswer: true,
      createdAt: before.body.createdAt, archivedAt: null, documentReady: true, expiresAt: before.body.expiresAt,
      recipients: [{
        recipientId: 'r1', label: 'Yulia', delivery: 'link', email: null, status: 'cancelled',
        sentAt: expect.any(Number), openedAt: null, answeredAt: null, delivered: null, expiresAt: before.body.expiresAt,
      }],
    }]);
  });

  it('archives and restores a sent group without publishing a failed write', async () => {
    const { app, dataDir } = await createApp();
    const readDisk = async () => (await createSharePageStore({ fsPromises: fs, path, dataDir }).list())[0];
    const original = await readDisk();
    const archive = (archived) => request(app).post(`${BASE}/archive`).send({ archived });
    await archive('false').expect(400);
    await archive(true).expect(200, { archived: true });
    const { archivedAt } = await readDisk();
    expect(archivedAt).toEqual(expect.any(Number));
    const temporary = path.join(dataDir, 'share-pages', `${original.id}.json.${process.pid}.tmp`);
    await fs.mkdir(temporary);
    await archive(false).expect(500);
    expect((await request(app).get(BASE)).body.archivedAt).toBe(archivedAt);
    expect((await readDisk()).archivedAt).toBe(archivedAt);
    await fs.rmdir(temporary);
    await archive(false).expect(200, { archived: false });
    expect(await readDisk()).toEqual({ ...original, archivedAt: null });
  });

  it('rejects comparison on the link fallback route', async () => {
    const { app } = await createApp();
    const contact = `${BASE}/recipients/r1/contact`;
    await request(app).post(contact).send({ action: 'compared' }).expect(400);
    await request(app).post(contact).send({ action: 'use-link' }).expect(409);
  });

  it('answer 404 for an unknown call and 403 enterprise_mode when sharing is unavailable', async () => {
    const { app, disable, relay } = await createApp();
    await request(app).get('/api/openchamber/sessions/ses_1/share-pages/other').expect(404);
    disable();
    await request(app).get(SENT).expect(403);
    await request(app).post(`${BASE}/archive`).send({ archived: true }).expect(403);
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
