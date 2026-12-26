import crypto from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createAgentToolRuntime } from '../agent-tool/runtime.js';
import { BrowserControlError } from '../browser-control/broker.js';
import { createEnvironmentStore } from '../environment/store.js';
import { OpenChamberControlError } from './error.js';
import { registerOpenChamberControlRoutes } from './routes.js';
import { createSavedSecrets, createSecretFiles, createSecretRequests } from './secret-request.js';
import { createSecretLeases } from './secret-run.js';
import { createTerminalReadAction } from './terminal-read.js';

const createApp = (execute, answerPage = vi.fn()) => {
  const app = express();
  registerOpenChamberControlRoutes(app, { controlService: { execute, answerPage } });
  return app;
};

describe('OpenChamber control route', () => {
  it('withholds squad attachments from a paired hub when file sharing is disabled', async () => {
    const app = express();
    const execute = vi.fn(async () => ({ base64: 'ZmlsZQ==' }));
    registerOpenChamberControlRoutes(app, { controlService: { execute },
      hubCallerOf: async req => req.headers.authorization ? { hub: 'hub', hubLabel: 'Laptop' } : null });
    const body = { action: 'lead.poolDetails', input: { sessionId: 'lead', poolId: 'pool_1', key: 'build', artifactId: crypto.randomUUID() } };
    const read = () => request(app).post('/api/openchamber/control').set('authorization', 'Bearer hub-token').send(body);
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    vi.stubEnv('OPENCHAMBER_ALLOW_REMOTE_MACHINES', '1');
    try {
      await read().expect(403);
      expect(execute).not.toHaveBeenCalled();
      await request(app).post('/api/openchamber/control').set('authorization', 'Bearer hub-token')
        .send({ action: body.action, input: { sessionId: 'lead', poolId: 'pool_1' } }).expect(200);
      await request(app).post('/api/openchamber/control').send(body).expect(200);
      vi.stubEnv('OPENCHAMBER_ALLOW_REMOTE_MACHINE_FILES', '1');
      await read().expect(200);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('lets the service read a paired hub\'s standing again from that hub\'s own request', async () => {
    const hubStandingOf = vi.fn(async (req) => (req.headers.authorization === 'Bearer hub-token' ? 'agents_off' : 'allowed'));
    let standing = null;
    const execute = vi.fn(async (_action, _input, _directory, options) => {
      standing = await options.hubStanding();
      return { tasks: [] };
    });
    const app = express();
    registerOpenChamberControlRoutes(app, { controlService: { execute, answerPage: vi.fn() }, hubCallerOf: async () => ({ hub: 'hub-1', hubLabel: 'Laptop' }), hubStandingOf });

    await request(app).post('/api/openchamber/node/agent-action').set('authorization', 'Bearer hub-token').send({ action: 'schedule.list', input: { projectId: 'project-1' } }).expect(200);
    expect(standing).toBe('agents_off');
  });

  it('is a thin adapter over the control service', async () => {
    const execute = vi.fn(async () => ({ projects: [] }));
    const response = await request(createApp(execute))
      .post('/api/openchamber/control')
      .send({ action: 'projects.list', input: {}, contextDirectory: '/repo' })
      .expect(200);
    expect(response.body).toEqual({ projects: [] });
    expect(execute).toHaveBeenCalledWith('projects.list', {}, '/repo', expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it('preserves service status and partial-result details', async () => {
    const execute = vi.fn(async () => {
      throw new OpenChamberControlError('dispatch failed', 500, {
        partial: true,
        partialAction: 'fork-created',
        sessionId: 'ses_fork',
        directory: '/repo',
      });
    });
    const response = await request(createApp(execute))
      .post('/api/openchamber/control')
      .send({ action: 'session.fork', input: {} })
      .expect(500);
    expect(response.body).toEqual({
      error: 'dispatch failed',
      partial: true,
      partialAction: 'fork-created',
      sessionId: 'ses_fork',
      directory: '/repo',
    });
  });

  it('keeps the status of a browser refusal instead of reporting 500', async () => {
    const execute = vi.fn(async () => {
      throw new BrowserControlError('The user is interacting with this page in the panel right now.', 409);
    });
    const response = await request(createApp(execute))
      .post('/api/openchamber/control')
      .send({ action: 'browser.click', input: {} })
      .expect(409);
    expect(response.body).toEqual({ error: 'The user is interacting with this page in the panel right now.' });
  });

  it('keeps the names of saved secrets from a caller that is not an agent, a paired hub included', async () => {
    const execute = vi.fn(async () => ({ project: ['API_TOKEN'], global: [] }));
    const app = express();
    registerOpenChamberControlRoutes(app, { controlService: { execute }, hubCallerOf: async (req) => req.headers.authorization ? { hub: 'hub', hubLabel: 'Laptop' } : null });
    for (const route of ['/api/openchamber/control', '/api/openchamber/node/agent-action']) {
      for (const hub of [true, false]) {
        const call = request(app).post(route);
        if (hub) call.set('authorization', 'Bearer hub-token');
        const response = await call.send({ action: 'secret.list', input: {}, contextDirectory: '/victim' }).expect(403);
        expect(JSON.stringify(response.body)).not.toContain('API_TOKEN');
      }
    }
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('terminal output', () => {
  const terminalRuntime = {
    listTerminals: () => [{ sessionId: 'term-1', cwd: '/repo', status: 'running', createdAt: 1, mode: 'interactive', purpose: 'shell' }],
    readTerminal: () => ({ sessionId: 'term-1', cwd: '/repo', status: 'running', text: 'marker-7f3a\n', truncated: false, retainedBytes: 12 }),
  };
  // The control service's terminal path with the setting turned on.
  const readTerminal = createTerminalReadAction({
    readSettings: async () => ({ agentTerminalToolEnabled: true }),
    getTerminalRuntime: () => terminalRuntime,
  });
  const execute = vi.fn(async (action, input, directory) => readTerminal(action, input, directory));

  it('is refused on the control route even with the setting on', async () => {
    const app = createApp(execute);
    for (const action of ['terminal.list', 'terminal.read']) {
      const response = await request(app)
        .post('/api/openchamber/control')
        .send({ action, input: { sessionId: 'term-1' }, contextDirectory: '/repo' })
        .expect(403);
      expect(JSON.stringify(response.body)).not.toContain('marker-7f3a');
      expect(JSON.stringify(response.body)).not.toContain('term-1');
    }
    expect(execute).not.toHaveBeenCalled();
  });

  it('still reaches an agent through the authenticated managed-tool callback', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-control-routes-'));
    try {
      const agentTool = createAgentToolRuntime({ crypto, fsPromises: fs, path, instanceDir: dataDir, getActivePort: () => 3901, executeAction: execute });
      await agentTool.materializePlugin({ includeTerminal: true });
      const token = agentTool.createChildEnv().OPENCHAMBER_AGENT_TOOL_TOKEN;
      const app = createApp(execute);
      agentTool.registerRoutes(app, express);

      const call = (authorization) => request(app)
        .post('/api/openchamber/agent-tool')
        .set('authorization', authorization)
        .send({ tool: 'openchamber_terminal', input: { action: 'terminal.read', sessionId: 'term-1' }, contextDirectory: '/repo' });

      await call('Bearer wrong').expect(401);
      const response = await call(`Bearer ${token}`).expect(200);
      expect(response.body).toMatchObject({ ok: true, action: 'terminal.read' });
      expect(JSON.stringify(response.body)).toContain('marker-7f3a');
    } finally {
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  });
});

describe('page answer route', () => {
  it('hands the answer to the waiting call', async () => {
    const answerPage = vi.fn(() => ({ answered: true }));
    const body = { sessionId: 'ses_1', callId: 'call_1', summary: 'Layout B', data: { layout: 'b' } };
    const response = await request(createApp(vi.fn(), answerPage))
      .post('/api/openchamber/render/answer')
      .send(body)
      .expect(200);
    expect(response.body).toEqual({ answered: true });
    expect(answerPage).toHaveBeenCalledWith(body);
  });

  it('reports a page that no longer waits as an error, never as success', async () => {
    const answerPage = vi.fn(() => {
      throw new OpenChamberControlError('This page is no longer waiting for an answer', 404);
    });
    const response = await request(createApp(vi.fn(), answerPage))
      .post('/api/openchamber/render/answer')
      .send({ sessionId: 'ses_1', callId: 'call_1', summary: 'B' })
      .expect(404);
    expect(response.body).toEqual({ error: 'This page is no longer waiting for an answer' });
  });
});

describe('secret card answers over plain HTTP', () => {
  const FAKE_TOKEN = 'fixture-token-not-real-1234';
  const PLAIN = { 'X-Forwarded-Proto': 'http' };
  const call = { sessionId: 'ses_1', callId: 'call_1' };

  const createSecretStand = async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-secret-route-'));
    const waiting = new EventEmitter();
    const store = createEnvironmentStore({ filePath: path.join(directory, 'environment.json'), savesSecrets: true });
    const requests = createSecretRequests({
      isEnabled: async () => true,
      files: createSecretFiles({ directory: path.join(directory, 'secrets') }),
      onWaitChange: (change) => waiting.emit(change.type),
      leases: createSecretLeases(),
      saved: createSavedSecrets({ store, projectIdFor: async () => 'path_app' }),
    });
    const app = express();
    registerOpenChamberControlRoutes(app, { controlService: { answerSecret: requests.answer, secretFields: requests.fields, forgetSavedSecret: requests.forgetSaved } });
    return { app, requests, store, directory, waitForCard: () => once(waiting, 'waiting') };
  };
  const secretFiles = (directory) => fs.readdir(path.join(directory, 'secrets')).catch(() => []);

  it('refuses a typed value, stores nothing and keeps the card waiting for a window that may send it', async () => {
    const stand = await createSecretStand();
    try {
      const pending = stand.requests.request({ label: 'Staging API token', reason: 'To log in to the staging API.' }, { ...call, directory: stand.directory });
      await stand.waitForCard();

      const refused = await request(stand.app).post('/api/openchamber/secret/answer').set(PLAIN).send({ ...call, value: FAKE_TOKEN });
      const fromLan = await request(stand.app).post('/api/openchamber/secret/answer').set('X-Forwarded-For', '192.168.1.20').send({ ...call, value: FAKE_TOKEN });
      expect([refused.status, refused.body.code, fromLan.status, fromLan.body.code]).toEqual([403, 'insecure_connection', 403, 'insecure_connection']);
      expect(stand.requests.isWaiting(call)).toBe(true);
      expect(await secretFiles(stand.directory)).toEqual([]);

      await request(stand.app).post('/api/openchamber/secret/answer').send({ ...call, value: FAKE_TOKEN }).expect(200);
      await expect(pending).resolves.toMatchObject({ answer: { status: 'saved' } });
    } finally {
      await fs.rm(stand.directory, { recursive: true, force: true });
    }
  });

  it('takes answers that carry no value: a decline, and a run on saved secrets the window only confirms', async () => {
    const stand = await createSecretStand();
    try {
      const declined = stand.requests.request({ label: 'Staging API token', reason: 'To log in to the staging API.' }, { ...call, directory: stand.directory });
      await stand.waitForCard();
      await request(stand.app).post('/api/openchamber/secret/answer').set(PLAIN).send({ ...call, declined: true }).expect(200);
      await expect(declined).resolves.toMatchObject({ answer: { status: 'declined' } });

      await stand.store.updateProject('path_app', { secrets: { API_TOKEN: FAKE_TOKEN } });
      const run = { program: process.execPath, args: ['-e', 'console.log("token-length=" + process.env.API_TOKEN.length)'], reason: 'To log in to the staging API.', inputs: [{ env: 'API_TOKEN', label: 'Staging API token' }] };
      const ran = stand.requests.run(run, { sessionId: 'ses_2', callId: 'call_1', directory: stand.directory, authorized: true });
      await stand.waitForCard();
      const typed = await request(stand.app).post('/api/openchamber/secret/answer').set(PLAIN)
        .send({ sessionId: 'ses_2', callId: 'call_1', values: { API_TOKEN: 'fixture-replacement-not-real' }, remember: [], save: [], saveGlobally: [], saved: [] });
      expect([typed.status, typed.body.code]).toEqual([403, 'insecure_connection']);
      await request(stand.app).post('/api/openchamber/secret/answer').set(PLAIN)
        .send({ sessionId: 'ses_2', callId: 'call_1', values: {}, remember: [], save: [], saveGlobally: [], saved: ['API_TOKEN'] }).expect(200);
      expect((await ran).stdout.trim()).toBe(`token-length=${FAKE_TOKEN.length}`);
    } finally {
      await fs.rm(stand.directory, { recursive: true, force: true });
    }
  });

  it('tells the window whether it may send a typed value from here', async () => {
    const { app, directory } = await createSecretStand();
    try {
      const plain = await request(app).get('/api/openchamber/secret/connection').set(PLAIN).expect(200);
      const local = await request(app).get('/api/openchamber/secret/connection').expect(200);
      const behindHttps = await request(app).get('/api/openchamber/secret/connection').set('X-Forwarded-Proto', 'https').expect(200);
      expect([plain.body, local.body, behindHttps.body]).toEqual([{ canSendValues: false }, { canSendValues: true }, { canSendValues: true }]);
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });
});
