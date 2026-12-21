import { describe, expect, test } from 'bun:test';
import express from 'express';
import request from 'supertest';
import { registerSessionKnowledgeRoutes } from './routes.js';

const summary = { notes: [], plans: [], memory: { global: 0, project: 0 } };
const createApp = (overrides = {}) => {
  const app = express();
  registerSessionKnowledgeRoutes(app, {
    sessionKnowledgeRuntime: {
      sync: async () => true,
      collectSummary: async () => summary,
      collectSummaryForSession: async () => summary,
      setPin: async () => ({ notes: [], plans: [] }),
      ...overrides,
    },
  });
  return app;
};

describe('session knowledge routes', () => {
  test('trims sync inputs and preserves optional, null and invalid styles', async () => {
    const calls = [];
    const app = createApp({ sync: async (...args) => { calls.push(args); return false; } });
    for (const style of [undefined, null, ' custom ', { text: 'invalid' }]) {
      const response = await request(app).post('/api/session-knowledge/sync').send({
        sessionId: ' session ', directory: ' /project ', responseStyleInstruction: style,
      });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ synced: false });
    }
    expect(calls).toEqual([
      ['session', '/project', undefined],
      ['session', '/project', null],
      ['session', '/project', ' custom '],
      ['session', '/project', undefined],
    ]);
  });

  test('an agent switch tells the session about the new agent before OpenCode gets the switch', async () => {
    const order = [];
    const app = createApp({ sync: async (...args) => { order.push(['sync', ...args]); return true; } });
    app.post('/api/session/:sessionId/agent', (req, res) => { order.push(['opencode', req.body]); res.status(204).end(); });

    const switched = await request(app).post('/api/session/ses_a/agent')
      .set('x-opencode-directory', encodeURIComponent('/my project')).send({ agent: 'plan' });
    expect(switched.status).toBe(204);
    expect(order).toEqual([['sync', 'ses_a', '/my project', undefined, 'plan'], ['opencode', { agent: 'plan' }]]);

    order.length = 0;
    await request(app).post('/api/session/ses_a/agent').send({ agent: 'plan' });
    await request(app).post('/api/session/ses_a/agent').set('x-opencode-directory', '/project').send({ agent: 7 });
    expect(order.map(([step]) => step)).toEqual(['opencode', 'opencode']);
  });

  test('rejects non-string and blank sync inputs', async () => {
    for (const sessionId of [null, 1, {}, [], ' ']) {
      const response = await request(createApp()).post('/api/session-knowledge/sync')
        .send({ sessionId, directory: '/project' });
      expect(response.status).toBe(400);
    }
  });

  test('selects the summary reader and answers a failed read as failed', async () => {
    const calls = [];
    const app = createApp({
      collectSummary: async (...args) => { calls.push(args); return summary; },
      collectSummaryForSession: async (...args) => { calls.push(args); throw new Error('unreadable'); },
    });
    expect((await request(app).get('/api/session-knowledge/summary')).body).toEqual(summary);
    expect((await request(app).get('/api/session-knowledge/summary').query({ directory: ' /project ' })).body).toEqual(summary);
    const failed = await request(app).get('/api/session-knowledge/summary').query({ directory: '/project', sessionId: ' session ' });
    expect(failed.status).toBe(500);
    expect(failed.body).toEqual({ error: 'Unable to read session knowledge' });
    expect(calls).toEqual([['/project'], ['session', '/project']]);
  });

  test('requires a boolean pin and preserves unchecked failure messages', async () => {
    const pin = { sessionId: ' session ', directory: ' /project ', id: ' constructor ', kind: 'note' };
    const calls = [];
    const app = createApp({ setPin: async (...args) => { calls.push(args); return { notes: ['constructor'], plans: [] }; } });
    expect((await request(app).post('/api/session-knowledge/pin').send({ ...pin, pinned: 'true' })).status).toBe(400);
    expect((await request(app).post('/api/session-knowledge/pin').send({ ...pin, pinned: false })).body)
      .toEqual({ pins: { notes: ['constructor'], plans: [] } });
    expect(calls).toEqual([['session', '/project', 'note', 'constructor', false, undefined]]);
    for (const failure of [null, 'failure', { message: 17 }, { message: '' }, new Error('failed')]) {
      const response = await request(createApp({ setPin: async () => { throw failure; } }))
        .post('/api/session-knowledge/pin').send({ ...pin, pinned: true });
      expect(response.status).toBe(500);
      expect(response.body).toEqual({ error: failure?.message ?? 'Unable to update pin' });
    }
  });
});
