import express from 'express';
import request from 'supertest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { createRoutingRuntime } from './runtime.js';
import { registerRoutingPromptRewrite, registerRoutingRoutes } from './routes.js';

/**
 * The send rewrite sits in front of the generic OpenCode proxy, which replays
 * `req.body` when a middleware parsed it. These tests mount the rewrite ahead
 * of a stand-in proxy that records what it would forward.
 */
const createApp = ({ routeSend, autoSessions = new Set() } = {}) => {
  const forwarded = [];
  const runtime = {
    noteModelSelection: vi.fn((sessionId, model) => {
      const auto = model?.providerID === 'openchamber' && model?.id === 'auto';
      if (auto) autoSessions.add(sessionId);
      else autoSessions.delete(sessionId);
      return auto;
    }),
    isAutoSession: (sessionId) => autoSessions.has(sessionId),
    routeSend: routeSend ?? vi.fn(async ({ body }) => {
      if (typeof body?.command === 'string') body.model = { providerID: 'openai', id: 'gpt-6-astra' };
      return {};
    }),
    describe: async () => ({ available: true, autoReady: true, tokenPresent: true, jevSource: 'typesafe', config: null, builtins: [] }),
    updateConfig: vi.fn(async () => ({ available: true })),
    setToken: vi.fn(async () => ({ available: true, tokenPresent: true })),
    clearToken: vi.fn(async () => ({ available: true, tokenPresent: false })),
    setClassifierSource: vi.fn(async () => ({ available: true })),
    setCustomEndpoint: vi.fn(async () => ({ available: true })),
    clearCustomEndpoint: vi.fn(async () => ({ available: true })),
    setGeminiKey: vi.fn(async () => ({ available: true, geminiKeyPresent: true })),
    clearGeminiKey: vi.fn(async () => ({ available: true, geminiKeyPresent: false })),
    testClassifier: vi.fn(async () => ({ ok: true })),
  };
  const app = express();
  registerRoutingRoutes(app, runtime);
  registerRoutingPromptRewrite(app, runtime);
  // Stand-in for the OpenCode proxy: a parsed body arrives as `req.body`, an
  // untouched stream arrives as raw bytes.
  app.use('/api', (req, res) => {
    if (req.body !== undefined) {
      forwarded.push({ path: req.path, parsed: true, body: req.body });
      return res.status(204).end();
    }
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      forwarded.push({ path: req.path, parsed: false, raw });
      res.status(204).end();
    });
  });
  return { app, runtime, forwarded };
};

describe('Gemini model settings', () => {
  it('uses the saved model for the probe, preserves the key and provider, and can switch back', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'routing-gemini-model-'));
    const fetchImpl = vi.fn(async () => Response.json({
      answers: { probe: { type: 'choice', choice: 'blue', confidence: 1 } },
    }));
    const mount = () => {
      const app = express();
      const runtime = createRoutingRuntime({
        dataDir,
        fetchImpl,
        buildOpenCodeUrl: () => 'http://localhost:1/',
        getOpenCodeAuthHeaders: () => ({}),
        enterpriseMode: () => false,
        readPinnedEndpoint: () => null,
        readProviderKeys: () => ({ zenKey: null, openrouterKey: null, vercelKey: null, geminiKey: null }),
      });
      registerRoutingRoutes(app, runtime);
      registerRoutingRoutes(app, runtime, true);
      return request(app);
    };
    const local = '/api/routing';
    const machine = '/api/config/machine-classification';
    const setModel = '/classifier/gemini/model';
    try {
      const app = mount();
      const unconfigured = await app.get(local).expect(200);
      expect(unconfigured.body.geminiModel).toBe('gemini-decision-1');
      const initial = await app.put(local + setModel).send({ model: 'gemini-decision-1' }).expect(200);
      expect(initial.body.classification.selected).toBe(unconfigured.body.classification.selected);
      const configured = await app.put(local + '/classifier/gemini').send({ key: 'mock-gemini-key' }).expect(200);
      expect(configured.body.geminiModel).toBe('gemini-decision-1');
      expect((await app.post(local + '/classifier/test').send({}).expect(200)).body.model).toBe('gemini-decision-1');
      await app.put(machine + setModel).send({ model: 'gemini-decision-2' }).expect(200);
      await app.put(local + setModel).send({ model: 'unknown-model' }).expect(400);

      const restarted = mount();
      const state = await restarted.get(local).expect(200);
      expect(state.body).toMatchObject({ geminiModel: 'gemini-decision-2', geminiKeyPresent: true, classification: { selected: 'gemini' } });
      expect(state.text).not.toContain('mock-gemini-key');
      const tested = await restarted.post(local + '/classifier/test').send({}).expect(200);
      expect(tested.body).toMatchObject({ ok: true, model: 'gemini-decision-2' });
      const [url, options] = fetchImpl.mock.lastCall;
      expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
      expect(options.headers['x-goog-api-key']).toBe('mock-gemini-key');
      expect(JSON.parse(options.body).model).toBe('gemini-decision-2');

      await restarted.put(local + setModel).send({ model: 'gemini-decision-1' }).expect(200);
      expect((await restarted.post(local + '/classifier/test').send({}).expect(200)).body.model).toBe('gemini-decision-1');
    } finally {
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  });
});

describe('routing send rewrite', () => {
  it('swallows the Auto sentinel on a model switch instead of forwarding it', async () => {
    const { app, runtime, forwarded } = createApp();
    await request(app)
      .post('/api/session/s1/model?directory=%2Frepo')
      .send({ model: { providerID: 'openchamber', id: 'auto' } })
      .expect(204);
    expect(forwarded).toEqual([]);
    expect(runtime.noteModelSelection).toHaveBeenCalledWith('s1', { providerID: 'openchamber', id: 'auto' }, '/repo');
    expect(runtime.isAutoSession('s1')).toBe(true);
  });

  it('drops the Auto sentinel from a session create so OpenCode never stores it', async () => {
    const { app, forwarded, runtime } = createApp();
    await request(app)
      .post('/api/session?directory=%2Frepo')
      .send({ title: 'btw', model: { providerID: 'openchamber', id: 'auto' }, agent: 'build' })
      .expect(204);
    expect(forwarded).toEqual([{ path: '/session', parsed: true, body: { title: 'btw', agent: 'build' } }]);
    expect(runtime.noteModelSelection).not.toHaveBeenCalled();

    await request(app).post('/api/session').send({ model: { providerID: 'anthropic', id: 'claude-opus-5' } }).expect(204);
    expect(forwarded[1]).toEqual({ path: '/session', parsed: true, body: { model: { providerID: 'anthropic', id: 'claude-opus-5' } } });
  });

  it('forwards a real model switch untouched and takes the session off Auto', async () => {
    const { app, forwarded, runtime } = createApp();
    await request(app).post('/api/session/s1/model').send({ model: { providerID: 'openchamber', id: 'auto' } }).expect(204);
    await request(app).post('/api/session/s1/model').send({ model: { providerID: 'anthropic', id: 'claude-opus-5' } }).expect(204);
    expect(forwarded).toEqual([{ path: '/session/s1/model', parsed: true, body: { model: { providerID: 'anthropic', id: 'claude-opus-5' } } }]);
    expect(runtime.isAutoSession('s1')).toBe(false);
  });

  it('routes a prompt in an Auto session and passes the directory along', async () => {
    const autoSessions = new Set(['s1']);
    const { app, runtime, forwarded } = createApp({ autoSessions });
    await request(app)
      .post('/api/session/s1/prompt?directory=%2Frepo')
      .send({ text: 'hi' })
      .expect(204);
    expect(forwarded).toEqual([{ path: '/session/s1/prompt', parsed: true, body: { text: 'hi' } }]);
    expect(runtime.routeSend).toHaveBeenCalledWith({ sessionId: 's1', directory: '/repo', body: { text: 'hi' } });
  });

  it('decodes a URI-encoded directory header the way OpenCode reads it', async () => {
    const { app, runtime } = createApp({ autoSessions: new Set(['s1']) });
    await request(app)
      .post('/api/session/s1/prompt')
      .set('x-opencode-directory', '%2Frepo')
      .send({ text: 'hi' })
      .expect(204);
    expect(runtime.routeSend).toHaveBeenCalledWith({ sessionId: 's1', directory: '/repo', body: { text: 'hi' } });
  });

  it('decodes a directory header marked as URI-encoded', async () => {
    const { app, runtime } = createApp();
    await request(app)
      .post('/api/session/s1/model')
      .set('x-opencode-directory', '%2Frepo')
      .set('x-opencode-directory-encoding', 'uri')
      .send({ model: { providerID: 'openchamber', id: 'auto' } })
      .expect(204);
    expect(runtime.noteModelSelection).toHaveBeenCalledWith('s1', { providerID: 'openchamber', id: 'auto' }, '/repo');
  });

  it('forwards a directory header without percent-escapes untouched', async () => {
    const { app, runtime } = createApp({ autoSessions: new Set(['s1']) });
    await request(app)
      .post('/api/session/s1/prompt')
      .set('x-opencode-directory', '/repo')
      .send({ text: 'hi' })
      .expect(204);
    expect(runtime.routeSend).toHaveBeenCalledWith({ sessionId: 's1', directory: '/repo', body: { text: 'hi' } });
  });

  it('keeps a directory header with malformed escapes as it arrived', async () => {
    const { app, runtime } = createApp({ autoSessions: new Set(['s1']) });
    await request(app)
      .post('/api/session/s1/prompt')
      .set('x-opencode-directory', '%2Frepo%ZZ')
      .send({ text: 'hi' })
      .expect(204);
    expect(runtime.routeSend).toHaveBeenCalledWith({ sessionId: 's1', directory: '%2Frepo%ZZ', body: { text: 'hi' } });
  });

  it('leaves a send in a session that is not on Auto unread', async () => {
    const { app, runtime, forwarded } = createApp();
    await request(app).post('/api/session/s1/prompt').send({ text: 'hi' }).expect(204);
    expect(runtime.routeSend).not.toHaveBeenCalled();
    expect(forwarded[0].parsed).toBe(false);
  });

  it('leaves the stream untouched when the body is not JSON', async () => {
    const text = createApp({ autoSessions: new Set(['s1']) });
    await request(text.app).post('/api/session/s1/command').set('content-type', 'text/plain').send('raw').expect(204);
    expect(text.forwarded[0]).toEqual({ path: '/session/s1/command', parsed: false, raw: 'raw' });
  });


  it('routes a form reply in a routed session onto the real model before forwarding the answer', async () => {
    const order = [];
    const { app, forwarded } = createApp({
      autoSessions: new Set(['s1']),
      routeSend: vi.fn(async () => { order.push(`switched with ${forwarded.length} forwarded`); }),
    });
    await request(app)
      .post('/api/session/s1/form/f1/reply?directory=%2Frepo')
      .send({ answer: { choice: 'ship it' } })
      .expect(204);
    expect(order).toEqual(['switched with 0 forwarded']);
    expect(forwarded).toEqual([{ path: '/session/s1/form/f1/reply', parsed: true, body: { answer: { choice: 'ship it' } } }]);
  });

  it('leaves a form unanswered when its reply cannot be routed', async () => {
    const { app, forwarded } = createApp({
      autoSessions: new Set(['s1']),
      routeSend: vi.fn(async () => { throw Object.assign(new Error('no fallback'), { status: 400 }); }),
    });
    const response = await request(app).post('/api/session/s1/form/f1/reply').send({ answer: { choice: 'ship it' } });
    expect(response.status).toBe(400);
    expect(forwarded).toEqual([]);
  });

  it('passes a form reply outside a routed session through as a stream', async () => {
    const { app, runtime, forwarded } = createApp();
    await request(app)
      .post('/api/session/global/form/f1/reply')
      .set('content-type', 'application/json')
      .send('{"answer":{"choice":"ok"}}')
      .expect(204);
    expect(runtime.routeSend).not.toHaveBeenCalled();
    expect(forwarded).toEqual([{ path: '/session/global/form/f1/reply', parsed: false, raw: '{"answer":{"choice":"ok"}}' }]);
  });

  it('answers with the runtime error instead of forwarding an unroutable send', async () => {
    const { app, forwarded } = createApp({
      autoSessions: new Set(['s1']),
      routeSend: vi.fn(async () => { throw Object.assign(new Error('no fallback'), { status: 400 }); }),
    });
    const response = await request(app).post('/api/session/s1/prompt').send({ text: 'hi' });
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'no fallback' });
    expect(forwarded).toEqual([]);
  });

  it.each([
    [],
    { text: 42, files: 'invalid', agent: false },
  ])('passes an unchecked JSON body through routing unchanged: %j', async (body) => {
    const { app, runtime, forwarded } = createApp({ autoSessions: new Set(['s1']) });
    await request(app).post('/api/session/s1/prompt').send(body).expect(204);
    expect(runtime.routeSend).toHaveBeenCalledWith({ sessionId: 's1', directory: undefined, body });
    expect(forwarded[0].body).toEqual(body);
  });

  it.each([
    [{ status: 409, message: false }, 409, false],
    [{ status: '400', message: 42 }, 500, 42],
    [null, 500, 'Routing request failed'],
  ])('preserves loose thrown error fields: %j', async (error, status, message) => {
    const { app, forwarded } = createApp({
      autoSessions: new Set(['s1']),
      routeSend: vi.fn(async () => { throw error; }),
    });
    const response = await request(app).post('/api/session/s1/prompt').send({ text: 'hi' });
    expect(response.status).toBe(status);
    expect(response.body).toEqual({ error: message });
    expect(forwarded).toEqual([]);
  });
});

describe('routing routes', () => {
  it('leaves input validation to the runtime', async () => {
    const { app, runtime } = createApp();
    await request(app).put('/api/routing/token').send({ token: false }).expect(200);
    expect(runtime.setToken).toHaveBeenCalledWith(false);
    await request(app).put('/api/routing/classifier').send({ source: [] }).expect(200);
    expect(runtime.setClassifierSource).toHaveBeenCalledWith([]);
    await request(app).put('/api/routing/classifier/custom').send({ url: 42, model: false }).expect(200);
    expect(runtime.setCustomEndpoint).toHaveBeenCalledWith({ url: 42, model: false, key: undefined, format: undefined });
    await request(app).post('/api/routing/classifier/test').send({ custom: 'invalid' }).expect(200);
    expect(runtime.testClassifier).toHaveBeenCalledWith({ url: undefined, model: undefined, key: undefined, format: undefined }, false);
    await request(app).post('/api/routing/classifier/test').send({ custom: null }).expect(200);
    expect(runtime.testClassifier).toHaveBeenLastCalledWith(undefined, false);
  });

  it('serves state, saves config and manages the token', async () => {
    const { app, runtime } = createApp();
    const state = await request(app).get('/api/routing').expect(200);
    expect(state.body).toMatchObject({ available: true, autoReady: true });
    await request(app).put('/api/routing').send({ config: { enabled: true } }).expect(200);
    expect(runtime.updateConfig).toHaveBeenCalledWith({ enabled: true });
    await request(app).put('/api/routing/token').send({ token: 'ts-key' }).expect(200);
    expect(runtime.setToken).toHaveBeenCalledWith('ts-key');
    await request(app).delete('/api/routing/token').expect(200);
    expect(runtime.clearToken).toHaveBeenCalled();
    await request(app).put('/api/routing/classifier').send({ source: 'zen-key' }).expect(200);
    expect(runtime.setClassifierSource).toHaveBeenCalledWith('zen-key');
    await request(app).put('/api/routing/classifier/custom').send({ url: 'https://jev.example.com/v1', model: 'jev-latest', key: 'k', format: 'decisions', extra: true }).expect(200);
    expect(runtime.setCustomEndpoint).toHaveBeenCalledWith({ url: 'https://jev.example.com/v1', model: 'jev-latest', key: 'k', format: 'decisions' });
    await request(app).delete('/api/routing/classifier/custom').expect(200);
    expect(runtime.clearCustomEndpoint).toHaveBeenCalled();
    await request(app).put('/api/routing/classifier/gemini').send({ key: 'g-key', extra: true }).expect(200);
    expect(runtime.setGeminiKey).toHaveBeenCalledWith('g-key');
    await request(app).delete('/api/routing/classifier/gemini').expect(200);
    expect(runtime.clearGeminiKey).toHaveBeenCalled();
  });

});
