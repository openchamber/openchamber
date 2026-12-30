import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createHarnessService } from './index.js';
import { PiHarnessAdapter } from './adapters/pi/adapter.js';

const fixturePath = fileURLToPath(new URL('./test-fixtures/fake-pi.mjs', import.meta.url));
const yieldToEventLoop = () => new Promise((resolve) => setImmediate(resolve));

const waitFor = async (check, timeoutMs = 5_000) => {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await yieldToEventLoop();
  }
  throw lastError ?? new Error('Timed out waiting for condition');
};

const createTestHarness = async (existingDataDir) => {
  const dataDir = existingDataDir ?? await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-harness-'));
  const events = [];
  const service = createHarnessService({
    dataDir,
    readSettings: () => ({}),
    adapterFactory: (config) => new PiHarnessAdapter({
      id: config.id,
      command: [process.execPath, fixturePath],
    }),
    publish: (event) => {
      events.push({ type: event.type, properties: event.properties });
    },
  });
  const app = express();
  service.registerRoutes(app);
  return { dataDir, service, app, events };
};

const cleanup = async (testHarness) => {
  if (!testHarness) return;
  await testHarness.service.close();
  await fs.rm(testHarness.dataDir, { recursive: true, force: true });
};

describe('harness service with a fake Pi runtime', () => {
  let testHarness = null;

  afterEach(async () => {
    await cleanup(testHarness);
    testHarness = null;
  });

  it('lists Pi snapshots and catalogs through the canonical API', async () => {
    testHarness = await createTestHarness();
    const response = await request(testHarness.app).get('/api/harnesses').expect(200);
    expect(response.body.contractVersion).toBe(1);
    const pi = response.body.harnesses.find((entry) => entry.id === 'pi');
    expect(pi).toMatchObject({ id: 'pi', kind: 'pi', source: 'builtin', status: 'ready', enabled: true, diagnosticAvailable: true });
    expect(pi.catalog.models.map((model) => model.id)).toEqual(['fake/model-a', 'fake/model-b']);
    expect(pi.catalog.models[0]).toMatchObject({
      contextWindowMaxTokens: 128000,
      maxOutputTokens: 32768,
      inputModalities: ['text', 'image'],
    });
    expect(pi.catalog.models[1]).toMatchObject({
      contextWindowMaxTokens: 64000,
      maxOutputTokens: 8192,
      inputModalities: ['text'],
    });
    expect(pi.catalog.thinkingOptions.map((option) => option.id)).toEqual(['low', 'high']);
    expect(pi.catalog.modes).toEqual([]);

    const diagnostic = await request(testHarness.app).get('/api/harnesses/pi/diagnostic').expect(200);
    expect(diagnostic.body.version).toBe('fake-pi 1.2.3');
    expect(diagnostic.body.diagnostic).toContain('Version: fake-pi 1.2.3');
  });

  it('creates a session with a caller-provided id and renames it', async () => {
    testHarness = await createTestHarness();
    const created = await request(testHarness.app)
      .post('/api/harness/sessions')
      .send({ id: 'hses_clientminted', harnessId: 'pi', directory: testHarness.dataDir, title: 'Initial title' })
      .expect(201);
    expect(created.body).toMatchObject({ id: 'hses_clientminted', title: 'Initial title' });

    const renamed = await request(testHarness.app)
      .patch('/api/harness/sessions/hses_clientminted')
      .send({ title: 'Renamed session' })
      .expect(200);
    expect(renamed.body.title).toBe('Renamed session');
    const fetched = await request(testHarness.app).get('/api/harness/sessions/hses_clientminted').expect(200);
    expect(fetched.body.title).toBe('Renamed session');

    await request(testHarness.app)
      .post('/api/harness/sessions')
      .send({ id: 'bad-id', harnessId: 'pi', directory: testHarness.dataDir })
      .expect(400);
  });

  it('creates a session, streams a turn, persists the timeline, and reports events', async () => {
    testHarness = await createTestHarness();
    const created = await request(testHarness.app)
      .post('/api/harness/sessions')
      .send({ harnessId: 'pi', directory: testHarness.dataDir })
      .expect(201);
    const sessionId = created.body.id;
    expect(sessionId).toMatch(/^hses_/);
    expect(created.body).toMatchObject({ harnessId: 'pi', status: 'idle' });
    expect(created.body.config).toMatchObject({ model: 'fake/model-a', thinkingOption: 'high' });

    const prompt = await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/prompt`)
      .send({ clientMessageId: 'msg-1', content: [{ type: 'text', text: 'hello' }] })
      .expect(202);
    expect(prompt.body).toMatchObject({ accepted: true, clientMessageId: 'msg-1' });
    expect(prompt.body.turnId).toMatch(/^turn_/);

    const session = await waitFor(async () => {
      const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}`).expect(200);
      return response.body.status === 'idle' ? response.body : null;
    });
    expect(session.pendingRequests).toEqual([]);

    const timelineResponse = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}/timeline`).expect(200);
    const entries = timelineResponse.body.entries;
    expect(entries.map((entry) => entry.item.type)).toEqual(expect.arrayContaining(['user_message', 'reasoning', 'assistant_message']));
    const assistant = entries.find((entry) => entry.item.type === 'assistant_message');
    expect(assistant?.item.id).toMatch(/^assistant:/);
    expect(entries.every((entry, index) => entry.seq > 0 && (index === 0 || entry.seq > entries[index - 1].seq))).toBe(true);

    const eventTypes = testHarness.events.map((event) => {
      const eventBody = event.properties.event;
      return eventBody?.type;
    });
    expect(eventTypes).toEqual(expect.arrayContaining(['session.updated', 'timeline.item', 'turn.started', 'turn.completed']));

    const pageResponse = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}/timeline?limit=2`).expect(200);
    expect(pageResponse.body.entries).toHaveLength(2);
    expect(pageResponse.body.hasMore).toBe(true);
    expect(pageResponse.body.nextAfterSeq).toBe(pageResponse.body.entries[1].seq);

    const duplicate = await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/prompt`)
      .send({ clientMessageId: 'msg-1', content: [{ type: 'text', text: 'hello' }] })
      .expect(202);
    expect(duplicate.body.turnId).toBe(prompt.body.turnId);
  });

  it('answers Pi extension questions through session requests', async () => {
    testHarness = await createTestHarness();
    const created = await request(testHarness.app).post('/api/harness/sessions').send({ harnessId: 'pi', directory: testHarness.dataDir }).expect(201);
    const sessionId = created.body.id;
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/prompt`)
      .send({ content: [{ type: 'text', text: 'ask question' }] })
      .expect(202);

    const pending = await waitFor(async () => {
      const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}`).expect(200);
      return response.body.pendingRequests.length > 0 ? response.body.pendingRequests[0] : null;
    });
    expect(pending).toMatchObject({ kind: 'question', title: 'Pick one' });
    expect(pending.choices.map((choice) => choice.id)).toEqual(['A', 'B']);

    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/requests/${encodeURIComponent(pending.id)}/respond`)
      .send({ kind: 'question', answers: ['B'] })
      .expect(200);

    const entries = await waitFor(async () => {
      const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}/timeline`).expect(200);
      const timeline = response.body.entries;
      return timeline.some((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'picked:B') ? timeline : null;
    });
    expect(entries.some((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'picked:B')).toBe(true);
    const session = await waitFor(async () => {
      const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}`).expect(200);
      return response.body.pendingRequests.length === 0 && response.body.status === 'idle' ? response.body : null;
    });
    expect(session.pendingRequests).toEqual([]);
  });

  it('interrupts an active turn and idles the session', async () => {
    testHarness = await createTestHarness();
    const created = await request(testHarness.app).post('/api/harness/sessions').send({ harnessId: 'pi', directory: testHarness.dataDir }).expect(201);
    const sessionId = created.body.id;
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/prompt`)
      .send({ content: [{ type: 'text', text: 'no settle' }] })
      .expect(202);

    await waitFor(async () => {
      const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}/timeline`).expect(200);
      return response.body.entries.some((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'partial');
    });

    const interrupt = await request(testHarness.app).post(`/api/harness/sessions/${sessionId}/interrupt`).expect(200);
    expect(interrupt.body).toEqual({ settled: true });
    const session = await waitFor(async () => {
      const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}`).expect(200);
      return response.body.status === 'idle' ? response.body : null;
    });
    expect(session.status).toBe('idle');

    const idleInterrupt = await request(testHarness.app).post(`/api/harness/sessions/${sessionId}/interrupt`).expect(200);
    expect(idleInterrupt.body).toEqual({ settled: true });
  });

  it('configures a model on an idle session and rejects unsupported modes', async () => {
    testHarness = await createTestHarness();
    const created = await request(testHarness.app).post('/api/harness/sessions').send({ harnessId: 'pi', directory: testHarness.dataDir }).expect(201);
    const sessionId = created.body.id;

    const configured = await request(testHarness.app)
      .patch(`/api/harness/sessions/${sessionId}`)
      .send({ model: 'fake/model-b', thinkingOption: 'low' })
      .expect(200);
    expect(configured.body.config).toMatchObject({ model: 'fake/model-b', thinkingOption: 'low' });

    const invalidModel = await request(testHarness.app)
      .patch(`/api/harness/sessions/${sessionId}`)
      .send({ model: 'missing/model' })
      .expect(422);
    expect(invalidModel.body.code).toBe('HARNESS_CONFIGURATION_INVALID');

    const unsupportedMode = await request(testHarness.app)
      .patch(`/api/harness/sessions/${sessionId}`)
      .send({ mode: 'plan' })
      .expect(409);
    expect(unsupportedMode.body.code).toBe('HARNESS_CAPABILITY_UNSUPPORTED');
  });

  it('keeps a stored session and its timeline after a service restart', async () => {
    testHarness = await createTestHarness();
    const created = await request(testHarness.app).post('/api/harness/sessions').send({ harnessId: 'pi', directory: testHarness.dataDir }).expect(201);
    const sessionId = created.body.id;
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/prompt`)
      .send({ clientMessageId: 'before-restart', content: [{ type: 'text', text: 'first' }] })
      .expect(202);
    await waitFor(async () => {
      const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}`).expect(200);
      return response.body.status === 'idle' ? response.body : null;
    });

    const dataDir = testHarness.dataDir;
    await testHarness.service.close();
    testHarness = await createTestHarness(dataDir);

    const listed = await request(testHarness.app).get('/api/harness/sessions').expect(200);
    expect(listed.body.sessions.map((entry) => entry.id)).toContain(sessionId);
    const before = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}/timeline`).expect(200);
    expect(before.body.entries.some((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'ok')).toBe(true);

    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/prompt`)
      .send({ clientMessageId: 'after-restart', content: [{ type: 'text', text: 'second' }] })
      .expect(202);
    const entries = await waitFor(async () => {
      const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}/timeline`).expect(200);
      const timeline = response.body.entries;
      return timeline.filter((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'ok').length >= 2 ? timeline : null;
    });
    expect(entries.some((entry) => entry.item.type === 'user_message' && entry.item.text === 'second')).toBe(true);
  });

  it('archives, restores, and deletes sessions', async () => {
    testHarness = await createTestHarness();
    const created = await request(testHarness.app).post('/api/harness/sessions').send({ harnessId: 'pi', directory: testHarness.dataDir }).expect(201);
    const sessionId = created.body.id;

    const archived = await request(testHarness.app).post(`/api/harness/sessions/${sessionId}/archive`).send({ archived: true }).expect(200);
    expect(archived.body.status).toBe('archived');
    const blocked = await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/prompt`)
      .send({ content: [{ type: 'text', text: 'hello' }] })
      .expect(409);
    expect(blocked.body.code).toBe('SESSION_ARCHIVED');

    const restored = await request(testHarness.app).post(`/api/harness/sessions/${sessionId}/archive`).send({ archived: false }).expect(200);
    expect(restored.body.status).toBe('idle');
    await request(testHarness.app).post(`/api/harness/sessions/${sessionId}/prompt`).send({ content: [{ type: 'text', text: 'hello' }] }).expect(202);
    await waitFor(async () => {
      const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}`).expect(200);
      return response.body.status === 'idle';
    });

    await request(testHarness.app).delete(`/api/harness/sessions/${sessionId}`).expect(204);
    await request(testHarness.app).get(`/api/harness/sessions/${sessionId}`).expect(404);
    await request(testHarness.app).delete(`/api/harness/sessions/${sessionId}`).expect(404);
  });
});
