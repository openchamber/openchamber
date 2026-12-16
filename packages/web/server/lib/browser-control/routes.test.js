import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';

import { createBrowserControlBroker } from './broker.js';
import { createPreferredBrowserClient } from './preferred-client.js';
import { registerBrowserControlRoutes } from './routes.js';
import { markHubRequest } from '../upstreams/own-origin.js';

/**
 * These run against a real Express app on purpose. This server attaches body
 * parsing per route, so a route that forgets it still *registers* fine and only
 * fails when a client posts to it — which surfaces to the agent as an
 * unexplained timeout, nowhere near the cause.
 */
const createApp = ({ listeners = 1, hub = false } = {}) => {
  const emitted = [];
  let sequence = 0;
  const broker = createBrowserControlBroker({
    emitRequest: (payload) => {
      emitted.push(payload);
      return listeners;
    },
    createId: () => {
      sequence += 1;
      return `req-${sequence}`;
    },
  });

  const preferredClient = createPreferredBrowserClient({
    getClients: () => [{ openchamberConnectionId: 'desktop', openchamberBrowserCapable: true }],
    broadcast: () => {},
  });

  const app = express();
  if (hub) app.use((req, _res, next) => {
    markHubRequest(req, 'test-hub');
    next();
  });
  registerBrowserControlRoutes(app, { express, broker, preferredClient });
  return { app, broker, emitted, preferredClient };
};

describe('browser control active route', () => {
  it('makes the reporting window the preferred one', async () => {
    const { app, preferredClient } = createApp();

    await request(app)
      .post('/api/browser-control/active')
      .send({ connectionId: 'desktop' })
      .expect(200, { preferredConnectionId: 'desktop' });

    expect(preferredClient.current()).toBe('desktop');
  });

  it('refuses a connection that is not open', async () => {
    const { app } = createApp();
    await request(app).post('/api/browser-control/active').send({ connectionId: 'gone' }).expect(409);
  });

  it('rejects a body with no connection id', async () => {
    const { app } = createApp();
    await request(app).post('/api/browser-control/active').send({}).expect(400);
  });
});

describe('browser control result route', () => {
  it('delivers a full-size capture through its own bounded result route', async () => {
    const { app, broker, emitted } = createApp();
    const inflight = broker.request('browser.capture', {});
    const data = { mime: 'image/jpeg', base64: 'A'.repeat(3 * 1024 * 1024), width: 2880, height: 1800 };
    const body = { requestId: emitted[0].requestId, ok: true, data };

    await request(app).post('/api/browser-control/result').send(body).expect(413);
    await request(app).post('/api/browser-control/capture-result').send(body).expect(200, { matched: true });
    expect(await inflight).toEqual(data);
  });

  it('lets a hub settle a rejected capture with an error on the ordinary result route', async () => {
    const { app, broker, emitted } = createApp({ hub: true });
    const inflight = broker.request('browser.capture', {}, { context: { sessionId: 'session-1', directory: '/project' } })
      .catch((error) => error);
    const body = { requestId: emitted[0].requestId, sessionId: 'session-1', action: 'browser.capture' };

    await request(app).post('/api/browser-control/result').send({ ...body, ok: true, data: { base64: 'AAAA' } }).expect(403);
    await request(app).post('/api/browser-control/result')
      .send({ ...body, ok: false, error: 'The server rejected the browser screenshot (HTTP 413).' })
      .expect(200, { matched: true });
    expect((await inflight).message).toContain('HTTP 413');
    expect(broker.pendingCount).toBe(0);
  });

  it('parses a posted JSON body and resolves the waiting request', async () => {
    const { app, broker, emitted } = createApp();
    const inflight = broker.request('browser.snapshot', {});

    await request(app)
      .post('/api/browser-control/result')
      .send({ requestId: emitted[0].requestId, ok: true, data: { url: 'http://localhost:3000/' } })
      .expect(200, { matched: true });

    expect(await inflight).toEqual({ url: 'http://localhost:3000/' });
  });

  it('accepts a snapshot large enough to carry a real page', async () => {
    const { app, broker, emitted } = createApp();
    const inflight = broker.request('browser.snapshot', {});

    const data = {
      url: 'http://localhost:3000/',
      text: 'x'.repeat(200_000),
      elements: Array.from({ length: 120 }, (_, index) => ({
        selector: `div:nth-of-type(${index})`,
        label: 'y'.repeat(100),
      })),
    };

    await request(app)
      .post('/api/browser-control/result')
      .send({ requestId: emitted[0].requestId, ok: true, data })
      .expect(200, { matched: true });

    const result = await inflight;
    expect(result.text).toHaveLength(200_000);
    expect(result.elements).toHaveLength(120);
  });

  it('propagates a client-reported failure', async () => {
    const { app, broker, emitted } = createApp();
    // Capture the outcome before posting: the rejection lands while the POST is
    // still in flight, and an unattached handler surfaces as an unhandled one.
    const outcome = broker.request('browser.click', { selector: '#nope' })
      .then(() => null, (error) => error);

    await request(app)
      .post('/api/browser-control/result')
      .send({ requestId: emitted[0].requestId, ok: false, error: 'No element matches #nope' })
      .expect(200, { matched: true });

    expect((await outcome)?.message).toBe('No element matches #nope');
  });

  it('reports matched: false for a response that arrived after the timeout', async () => {
    const { app } = createApp();
    await request(app)
      .post('/api/browser-control/result')
      .send({ requestId: 'expired', ok: true, data: {} })
      .expect(200, { matched: false });
  });

  it('rejects a body with no request id', async () => {
    const { app } = createApp();
    await request(app)
      .post('/api/browser-control/result')
      .send({ ok: true })
      .expect(400);
  });
});
