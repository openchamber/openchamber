import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { getGuestAuth, guestAuthPersistPath } from './auth-store.js';
import { registerGuestRoutes } from './routes.js';
import { serviceSettingsOf } from './settings.js';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const installed = async ({ settings, integration = true } = {}) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-secret-settings-'));
  roots.push(root);
  const packageRoot = path.join(root, 'package');
  await fs.mkdir(packageRoot);
  await fs.writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({ name: 'secret-test', version: '1.0.0', openchamber: {
    apiVersion: 1,
    contributes: {
      panel: { id: 'secret-test', name: 'Secret Test', icon: 'apps', entry: 'index.html' },
      settings,
      integration: integration ? {
        name: 'Acme',
        description: 'Tasks',
        token: { apiOrigin: 'https://api.acme.example' },
        settings: [{ id: 'workspace', label: 'Workspace' }, { id: 'key', label: 'Key', secret: true }],
      } : undefined,
    },
  } }));
  await fs.writeFile(path.join(packageRoot, 'index.html'), '<script src="main.js"></script>');
  await fs.writeFile(path.join(packageRoot, 'main.js'), 'void 0;');
  const app = express();
  registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git' });
  await request(app).post('/api/guests').send({ path: packageRoot }).expect(201);
  return { app, stored: async () => (await getGuestAuth('secret-test', guestAuthPersistPath(root)))?.settings };
};

describe('secret settings', () => {
  const settings = [{ title: 'Board', fields: [
    { type: 'text', id: 'title', label: 'Title', default: 'Team' },
    { type: 'boolean', id: 'compact', label: 'Compact', default: false },
    { type: 'select', id: 'view', label: 'View', options: [{ value: 'list', label: 'List' }] },
    { type: 'text', id: 'password', label: 'Password', secret: true },
  ] }];
  const url = '/api/guests/secret-test';
  it('never reuses a retired integration secret as an unset extension option', () => {
    const stored = { settings: { view: 'retired', key: 'current' }, extensionSettings: { password: { secret: true, value: 'saved' } } };
    expect(serviceSettingsOf(stored, { settings, integration: { settings: [{ id: 'key', secret: true }] } }))
      .toEqual({ key: 'current', password: 'saved', title: 'Team', compact: 'false' });
  });
  const update = (id, value, secret = false) => ({ id, value, secret });
  it('saves individual options without an integration and returns only public values on reload', async () => {
    const { app } = await installed({ settings, integration: false });
    const api = request(app);
    expect((await api.get(`${url}/oauth/status`)).body.settings).toEqual({ title: 'Team', compact: 'false' });
    for (const body of [update('view', 'grid'), update('compact', '1'), update('title', 42), update('constructor', 'bad'),
      update('other', 'bad'), update('password', 'hidden'), update('title', 'hidden', true)]) {
      await api.patch(`${url}/settings`).send(body).expect(400);
    }
    for (const body of [update('password', 'hidden', true), update('compact', 'true'), update('view', 'list'), update('title', '')]) {
      const saved = await api.patch(`${url}/settings`).send(body).expect(200);
      expect(saved.text).not.toContain('hidden');
    }
    const status = await api.get(`${url}/oauth/status`).expect(200);
    expect(status.body.settings).toEqual({ title: '', compact: 'true', view: 'list' });
    expect(status.body.secretsSet).toEqual(['password']);
    await api.put(`${url}/enabled`).send({ enabled: false }).expect(200);
    await api.patch(`${url}/settings`).send(update('title', 'Paused')).expect(403);
  });

  it('keeps the two forms independent when one replaces its settings', async () => {
    const { app } = await installed({ settings });
    const api = request(app);
    await api.patch(`${url}/settings`).send(update('title', 'Board')).expect(403);
    await api.put(`${url}/capabilities`).send({ granted: ['network'] }).expect(200);
    await api.put(`${url}/settings`).send({ key: 'hidden', workspace: 'one' }).expect(200);
    await api.patch(`${url}/settings`).send(update('title', 'Board')).expect(200);
    const saved = await api.put(`${url}/settings`).send({ workspace: 'two' }).expect(200);
    expect(saved.body.settings).toEqual({ title: 'Board', compact: 'false', workspace: 'two' });
    expect(saved.body.secretsSet).toEqual(['key']);
  });

  it('a secret is stored, and the answer names it without its value', async () => {
    const { app, stored } = await installed();
    const saved = await request(app).put('/api/guests/secret-test/settings').send({ key: 'hidden', workspace: 'acme' }).expect(200);
    expect(saved.body.settings).toEqual({ workspace: 'acme' });
    expect(saved.body.secretsSet).toEqual(['key']);
    expect(await stored()).toEqual({ key: 'hidden', workspace: 'acme' });
  });

  it('saving another field keeps a secret the card does not hold', async () => {
    const { app, stored } = await installed();
    await request(app).put('/api/guests/secret-test/settings').send({ key: 'hidden', workspace: 'acme' }).expect(200);
    await request(app).put('/api/guests/secret-test/settings').send({ workspace: 'other' }).expect(200);
    await request(app).put('/api/guests/secret-test/settings').send({ key: '', workspace: 'third' }).expect(200);
    expect(await stored()).toEqual({ key: 'hidden', workspace: 'third' });
  });

  it('a new value replaces it', async () => {
    const { app, stored } = await installed();
    await request(app).put('/api/guests/secret-test/settings').send({ key: 'hidden' }).expect(200);
    await request(app).put('/api/guests/secret-test/settings').send({ key: 'rotated' }).expect(200);
    expect((await stored()).key).toBe('rotated');
  });
});
