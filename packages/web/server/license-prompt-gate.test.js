import express from 'express';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerOpenCodeProxy } from './lib/opencode/proxy.js';

const listen = (app, host = '127.0.0.1') => new Promise((resolve, reject) => {
  const server = app.listen(0, host, () => resolve(server));
  server.once('error', reject);
});

const closeServer = (server) => new Promise((resolve, reject) => {
  if (!server) {
    resolve();
    return;
  }
  server.close((error) => {
    if (error) {
      reject(error);
      return;
    }
    resolve();
  });
});

const createLicenseRuntime = (overrides = {}) => ({
  limit: 20,
  getStatus: () => ({ state: 'missing' }),
  reserveConversation: () => ({ allowed: true, quota: { date: '2026-12-08', started: 0 }, limit: 20, reservationId: 'lic-1' }),
  cancelConversation: () => true,
  processStreamEvent: () => false,
  describe: () => ({ license: { state: 'missing' }, quota: { date: '2026-12-08', started: 0 }, limit: 20 }),
  getFingerprint: () => 'fingerprint',
  importLicense: () => ({ state: 'valid' }),
  importLicenseContent: () => ({ state: 'valid' }),
  ...overrides,
});

describe('license conversation gate', () => {
  let upstreamServer;
  let proxyServer;

  beforeEach(() => {
    vi.stubEnv('MADUODUO_BUILD_PROFILE', 'customer');
  });

  afterEach(async () => {
    await closeServer(proxyServer);
    await closeServer(upstreamServer);
    proxyServer = undefined;
    upstreamServer = undefined;
    vi.unstubAllEnvs();
  });

  const setup = async ({ session, promptStatus = 200, licenseRuntime = null, upstreamCalls = [] } = {}) => {
    const upstream = express();
    upstream.use(express.json());
    upstream.get('/api/session/:sessionID', (req, res) => {
      res.json(session ?? { id: req.params.sessionID });
    });
    const recordTurn = (action) => (req, res) => {
      upstreamCalls.push({ sessionID: req.params.sessionID, action, body: req.body });
      res.status(promptStatus).json({ ok: promptStatus < 400 });
    };
    upstream.post('/api/session/:sessionID/prompt', recordTurn('prompt'));
    upstream.post('/api/session/:sessionID/compact', recordTurn('compact'));
    upstream.post('/api/session/:sessionID/command', recordTurn('command'));
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      LONG_REQUEST_TIMEOUT_MS: 5_000,
      licenseRuntime,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer test-token' }),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
      ensureOpenCodeApiPrefix: () => {},
    });
    proxyServer = await listen(app);
    return `http://127.0.0.1:${proxyServer.address().port}`;
  };

  const sendTurn = (baseUrl, sessionID, action = 'prompt') => fetch(`${baseUrl}/api/session/${sessionID}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action === 'prompt' ? { id: 'msg_1', text: 'hello' } : {}),
  });

  it('forwards the prompt when the session has a model', async () => {
    const upstreamCalls = [];
    const baseUrl = await setup({
      session: { id: 'ses_1', model: { providerID: 'maduoduo-custom-a', id: 'model-a' } },
      upstreamCalls,
    });

    const response = await sendTurn(baseUrl, 'ses_1');
    expect(response.status).toBe(200);
    expect(upstreamCalls).toHaveLength(1);
  });

  it('rejects with NO_MODEL_CONFIGURED before reaching OpenCode', async () => {
    const upstreamCalls = [];
    const baseUrl = await setup({ session: { id: 'ses_1' }, upstreamCalls });

    const response = await sendTurn(baseUrl, 'ses_1');
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'NO_MODEL_CONFIGURED' });
    expect(upstreamCalls).toHaveLength(0);
  });

  it('rejects with the daily limit before reaching OpenCode', async () => {
    const upstreamCalls = [];
    const licenseRuntime = createLicenseRuntime({
      getStatus: () => ({ state: 'missing' }),
      reserveConversation: () => ({ allowed: false, quota: { date: '2026-12-08', started: 20 }, limit: 20 }),
    });
    const baseUrl = await setup({
      session: { id: 'ses_1', model: { providerID: 'maduoduo-custom-a', id: 'model-a' } },
      upstreamCalls,
      licenseRuntime,
    });

    const response = await sendTurn(baseUrl, 'ses_1');
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      error: 'DAILY_CONVERSATION_LIMIT_REACHED',
      limit: 20,
      used: 20,
      license: 'missing',
    });
    expect(upstreamCalls).toHaveLength(0);
  });

  it('counts compact and command turns through the same gate', async () => {
    const reserveConversation = vi.fn(() => ({ allowed: true, quota: { date: '2026-12-08', started: 3 }, limit: 20, reservationId: 'lic-c1' }));
    const upstreamCalls = [];
    const baseUrl = await setup({
      session: { id: 'ses_1', model: { providerID: 'maduoduo-custom-a', id: 'model-a' } },
      upstreamCalls,
      licenseRuntime: createLicenseRuntime({ reserveConversation }),
    });

    for (const action of ['compact', 'command']) {
      const response = await sendTurn(baseUrl, 'ses_1', action);
      expect(response.status).toBe(200);
    }
    expect(reserveConversation).toHaveBeenCalledTimes(2);
    expect(upstreamCalls).toHaveLength(2);
    expect(upstreamCalls.map((entry) => entry.action)).toEqual(['compact', 'command']);
  });

  it('rejects compact with the daily limit before reaching OpenCode', async () => {
    const upstreamCalls = [];
    const licenseRuntime = createLicenseRuntime({
      getStatus: () => ({ state: 'missing' }),
      reserveConversation: () => ({ allowed: false, quota: { date: '2026-12-08', started: 20 }, limit: 20 }),
    });
    const baseUrl = await setup({
      session: { id: 'ses_1', model: { providerID: 'maduoduo-custom-a', id: 'model-a' } },
      upstreamCalls,
      licenseRuntime,
    });

    for (const action of ['compact', 'command']) {
      const response = await sendTurn(baseUrl, 'ses_1', action);
      expect(response.status).toBe(429);
    }
    expect(upstreamCalls).toHaveLength(0);
  });

  it('skips quota for a valid license', async () => {
    const reserveConversation = vi.fn(() => ({ allowed: true, quota: { date: '2026-12-08', started: 0 }, limit: 20, reservationId: 'lic-1' }));
    const baseUrl = await setup({
      session: { id: 'ses_1', model: { providerID: 'maduoduo-custom-a', id: 'model-a' } },
      licenseRuntime: createLicenseRuntime({ getStatus: () => ({ state: 'valid' }), reserveConversation }),
    });

    const response = await sendTurn(baseUrl, 'ses_1');
    expect(response.status).toBe(200);
    expect(reserveConversation).not.toHaveBeenCalled();
  });

  it('releases the reservation when the upstream request fails', async () => {
    const cancelConversation = vi.fn(() => true);
    const baseUrl = await setup({
      session: { id: 'ses_1', model: { providerID: 'maduoduo-custom-a', id: 'model-a' } },
      promptStatus: 500,
      licenseRuntime: createLicenseRuntime({ cancelConversation }),
    });

    const response = await sendTurn(baseUrl, 'ses_1');
    expect(response.status).toBe(500);
    expect(cancelConversation).toHaveBeenCalledWith('lic-1');
  });
});
