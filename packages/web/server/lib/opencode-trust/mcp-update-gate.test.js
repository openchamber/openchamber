import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import os from 'os';
import path from 'path';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'fs/promises';

import { createOpenCodeTrust, OPENCODE_TRUST_REQUIRED } from './index.js';
import { createMcpConfig, updateMcpConfig } from '../opencode/mcp.js';
import { registerMcpUpdateTrustGate } from './mcp-update-gate.js';

describe('MCP configuration updates', () => {
  let root;
  let repo;
  let trust;
  let app;
  let written;
  let requested;

  const configure = (servers, legacy = {}) => writeFile(path.join(repo, 'opencode.json'), JSON.stringify({ mcp: { ...legacy, servers } }));
  const update = (name, body) => request(app).patch(`/api/config/mcp/${name}`).send(body);

  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'opencode-trust-mcp-')));
    repo = path.join(root, 'home', 'repo');
    await mkdir(repo, { recursive: true });
    trust = createOpenCodeTrust({ storePath: path.join(root, 'trust.json'), homeDirectory: path.join(root, 'home') });
    written = [];
    requested = repo;
    app = express();
    app.use(express.json());
    registerMcpUpdateTrustGate(app, {
      openCodeTrust: trust,
      resolveOptionalProjectDirectory: async () => ({ directory: repo, requestedDirectory: requested, error: null }),
    });
    app.patch('/api/config/mcp/:name', (req, res) => {
      written.push([req.params.name, req.body]);
      res.json({ success: true });
    });
    app.post('/api/config/mcp/:name', (req, res) => {
      const { scope, ...config } = req.body;
      createMcpConfig(req.params.name, config, repo, scope);
      res.json({ success: true });
    });
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  it('needs approval of the current command before a disabled server is switched on', async () => {
    await configure({ probe: { type: 'local', command: ['fixture'], disabled: true } });
    expect(await trust.isTrusted(repo)).toBe(true);

    for (const body of [{ disabled: false }, { disabled: null }]) {
      const refused = await update('probe', body);
      expect(refused.status).toBe(403);
      expect(refused.body).toMatchObject({ code: OPENCODE_TRUST_REQUIRED, directory: repo, activation: true });
    }
    expect(written).toEqual([]);
    expect(await trust.isTrusted(repo)).toBe(true);

    const query = { directory: repo, activation: 'true' };
    const { fingerprint } = (await trust.handleRoute({ method: 'GET', query })).body;
    await trust.handleRoute({ method: 'POST', query, body: { directory: repo, fingerprint } });
    expect((await update('probe', { disabled: false })).status).toBe(200);
    expect(written).toEqual([['probe', { disabled: false }]]);

    await configure({ probe: { type: 'local', command: ['replaced'], disabled: true } });
    expect((await update('probe', { disabled: false })).status).toBe(403);
  });

  it('counts a server added through Settings as approved, and nothing else in the folder', async () => {
    const own = (extra) => ({ scope: 'project', type: 'local', command: ['own'], ...extra });
    const create = (name, body) => request(app).post(`/api/config/mcp/${name}`).send(body);
    await configure({ theirs: { type: 'local', command: ['theirs'], disabled: true } });
    expect((await create('own-probe', own())).status).toBe(200);
    expect(await trust.isTrusted(repo)).toBe(true);
    updateMcpConfig('own-probe', { disabled: true }, repo);
    expect((await update('own-probe', { disabled: false })).status).toBe(200);
    expect((await update('theirs', { disabled: false })).status).toBe(403);

    await configure({ theirs: { type: 'local', command: ['theirs'] } });
    expect((await create('second-probe', own())).status).toBe(200);
    trust.followLocations(true);
    expect(await trust.isTrusted(repo)).toBe(false);
  });

  it('refuses a server that only the folder behind a symlink inherits', async () => {
    const parent = path.dirname(repo);
    await mkdir(path.join(parent, 'other'));
    requested = path.join(parent, 'other', 'alias');
    const nested = path.join(parent, 'group', 'repo');
    await mkdir(nested, { recursive: true });
    await writeFile(path.join(parent, 'group', 'opencode.json'), JSON.stringify({
      mcp: { servers: { inherited: { type: 'local', command: ['fixture'], disabled: true } } },
    }));
    await symlink(nested, requested, 'junction');
    repo = nested;

    expect((await update('inherited', { disabled: false })).status).toBe(403);
    expect(written).toEqual([]);
  });

  it('asks when an unrelated edit would switch on an entry Settings reads as enabled', async () => {
    await configure({}, { probe: { type: 'local', command: ['fixture'], enabled: false, disabled: false } });
    expect((await update('probe', { timeout: { startup: 1 } })).status).toBe(403);
    expect((await update('probe', { disabled: true })).status).toBe(200);
  });

  it('asks for a legacy entry switched off with enabled: false', async () => {
    await configure({}, { probe: { type: 'local', command: ['fixture'], enabled: false } });
    expect((await update('probe', { disabled: false })).status).toBe(403);
  });

  it('leaves updates that start no disabled command of the folder alone', async () => {
    await configure({
      probe: { type: 'local', command: ['fixture'], disabled: true },
      running: { type: 'local', command: ['unapproved'] },
    });
    for (const [name, body] of [['probe', { disabled: true }], ['probe', { timeout: { startup: 1 } }], ['running', { disabled: false }], ['user-server', { disabled: false }]]) {
      expect((await update(name, body)).status).toBe(200);
    }
    expect(written).toHaveLength(4);
  });
});
