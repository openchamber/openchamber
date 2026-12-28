import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { invalidateGuestCatalog } from './catalog.js';
import { registerGuestRoutes } from './routes.js';

const roots = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true }))); });

const writeManifest = (packageRoot, urlSchemes, capabilities = ['files']) => fs.writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({ name: 'app-links', version: '1.0.0', openchamber: {
  apiVersion: 1, contributes: {
    panel: { id: 'app-links', name: 'App Links', icon: 'apps' },
    background: { entry: 'index.html' },
    capabilities,
    urlSchemes,
  },
} }));

const installed = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-approval-')); roots.push(root);
  const packageRoot = path.join(root, 'package');
  await fs.mkdir(packageRoot);
  await writeManifest(packageRoot, ['slack']);
  await fs.writeFile(path.join(packageRoot, 'index.html'), '<script src="main.js"></script>');
  await fs.writeFile(path.join(packageRoot, 'main.js'), 'void 0;');
  const app = express();
  registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git' });
  const guest = (await request(app).post('/api/guests').send({ path: packageRoot }).expect(201)).body.guest;
  return { app, packageRoot, requested: guest.capabilities.requested };
};

const grants = async (app) => (await request(app).get('/api/guests').expect(200)).body.guests[0].capabilities.granted;

test('an approval for the URL schemes the dialog showed is recorded, and withdrawal still works', async () => {
  const { app, requested } = await installed();
  expect(requested).toContain('urlSchemes');
  await request(app).put('/api/guests/app-links/capabilities').send({ granted: requested, urlSchemes: ['slack'] }).expect(200);
  expect(await grants(app)).toEqual(requested);
  await request(app).put('/api/guests/app-links/capabilities').send({ granted: [] }).expect(200);
  expect(await grants(app)).toEqual([]);
});

test('an approval from a dialog that showed an older scheme list is refused without changing grants', async () => {
  const { app, packageRoot, requested } = await installed();
  await request(app).put('/api/guests/app-links/capabilities').send({ granted: requested, urlSchemes: ['slack'] }).expect(200);
  await writeManifest(packageRoot, ['slack', 'zoommtg']);
  invalidateGuestCatalog();
  const before = await grants(app);
  expect(before).not.toContain('urlSchemes');
  await request(app).put('/api/guests/app-links/capabilities').send({ granted: requested, urlSchemes: ['slack'] }).expect(409, { error: 'stale-approval' });
  await request(app).put('/api/guests/app-links/capabilities').send({ granted: requested }).expect(409, { error: 'stale-approval' });
  expect(await grants(app)).toEqual(before);
  await request(app).put('/api/guests/app-links/capabilities').send({ granted: requested, urlSchemes: ['zoommtg', 'slack'] }).expect(200);
  expect(await grants(app)).toEqual(requested);
});

test('adding workflow reads requires a fresh server approval', async () => {
  const { app, packageRoot, requested } = await installed();
  const approval = { granted: requested, urlSchemes: ['slack'] };
  await request(app).put('/api/guests/app-links/capabilities').send(approval).expect(200);
  await writeManifest(packageRoot, ['slack'], ['files', 'workflows']);
  invalidateGuestCatalog();

  await request(app).put('/api/guests/app-links/capabilities').send(approval).expect(400, { error: 'invalid-request' });
  expect(await grants(app)).not.toContain('workflows');

  await request(app).put('/api/guests/app-links/capabilities').send({ ...approval, granted: [...requested, 'workflows'] }).expect(200);
  expect(await grants(app)).toContain('workflows');
});

const writeToolFrameManifest = (packageRoot, matches) => fs.writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({
  name: 'metrics-view',
  version: '1.0.0',
  openchamber: {
    apiVersion: 1,
    contributes: {
      panel: { id: 'metrics-view', name: 'Metrics View', icon: 'bar-chart-line' },
      tools: matches.map((match) => ({ match, output: 'frame', frame: { entry: 'tool/index.html' } })),
    },
  },
}));

const installedToolFrame = async (matches = ['metrics_*']) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-tool-frame-approval-')); roots.push(root);
  const packageRoot = path.join(root, 'package');
  await fs.mkdir(path.join(packageRoot, 'tool'), { recursive: true });
  await writeToolFrameManifest(packageRoot, matches);
  await fs.writeFile(path.join(packageRoot, 'tool', 'index.html'), '<script src="main.js"></script>');
  await fs.writeFile(path.join(packageRoot, 'tool', 'main.js'), 'void 0;');
  const app = express();
  registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git' });
  const guest = (await request(app).post('/api/guests').send({ path: packageRoot }).expect(201)).body.guest;
  return { app, packageRoot, requested: guest.capabilities.requested };
};

test('toolFrames approval records shown patterns, allows withdrawal, and rejects stale pattern lists with 409', async () => {
  const { app, packageRoot, requested } = await installedToolFrame(['metrics_*']);
  expect(requested).toEqual(['toolFrames']);

  await request(app).put('/api/guests/metrics-view/capabilities').send({ granted: requested }).expect(409, { error: 'stale-approval' });
  await request(app).put('/api/guests/metrics-view/capabilities').send({ granted: requested, toolFrames: ['other_*'] }).expect(409, { error: 'stale-approval' });
  await request(app).put('/api/guests/metrics-view/capabilities').send({ granted: requested, toolFrames: ['metrics_*'] }).expect(200);
  expect(await grants(app)).toEqual(['toolFrames']);

  await writeToolFrameManifest(packageRoot, ['metrics_*', 'chart_*']);
  invalidateGuestCatalog();
  const before = await grants(app);
  expect(before).not.toContain('toolFrames');

  await request(app).put('/api/guests/metrics-view/capabilities').send({ granted: requested, toolFrames: ['metrics_*'] }).expect(409, { error: 'stale-approval' });
  await request(app).put('/api/guests/metrics-view/capabilities').send({ granted: requested }).expect(409, { error: 'stale-approval' });
  expect(await grants(app)).toEqual(before);

  await request(app).put('/api/guests/metrics-view/capabilities').send({ granted: requested, toolFrames: ['chart_*', 'metrics_*'] }).expect(200);
  expect(await grants(app)).toEqual(['toolFrames']);

  await request(app).put('/api/guests/metrics-view/capabilities').send({ granted: [] }).expect(200);
  expect(await grants(app)).toEqual([]);
});
