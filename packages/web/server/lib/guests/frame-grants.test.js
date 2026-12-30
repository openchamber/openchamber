import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { createGuestFrameGrants } from './frame-grants.js';
import { registerGuestRoutes } from './routes.js';

describe('extension frame grants', () => {
  test('a grant names one extension and lapses only after a long idle stretch', () => {
    let at = 0;
    const grants = createGuestFrameGrants({ now: () => at });
    const { grant } = grants.mint('resource-monitor');
    expect(grants.use(grant)).toBe('resource-monitor');

    // Each use keeps it alive.
    at += 11 * 60 * 60 * 1000;
    expect(grants.use(grant)).toBe('resource-monitor');
    at += 11 * 60 * 60 * 1000;
    expect(grants.use(grant)).toBe('resource-monitor');

    at += 13 * 60 * 60 * 1000;
    expect(grants.use(grant)).toBeNull();
  });

  test('anything but a minted grant opens nothing', () => {
    const grants = createGuestFrameGrants();
    grants.mint('resource-monitor');
    expect(grants.use('resource-monitor')).toBeNull();
    expect(grants.use('x'.repeat(32))).toBeNull();
    expect(grants.use('../../etc')).toBeNull();
    expect(grants.use(undefined)).toBeNull();
  });
});

const roots = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true }))); });

const installedPanel = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-frame-grant-')); roots.push(root);
  const packageRoot = path.join(root, 'package');
  await fs.mkdir(path.join(packageRoot, 'data'), { recursive: true });
  await fs.writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({ name: 'frame-test', version: '1.0.0', openchamber: {
    apiVersion: 1, contributes: { panel: { id: 'frame-test', name: 'Frame Test', icon: 'apps', entry: 'index.html' } },
  } }));
  await fs.writeFile(path.join(packageRoot, 'index.html'), '<script src="main.js"></script>');
  await fs.writeFile(path.join(packageRoot, 'main.js'), "fetch('data/items.json');");
  await fs.writeFile(path.join(packageRoot, 'data', 'items.json'), '[]');
  await fs.writeFile(path.join(root, 'secret.txt'), 'outside');
  const app = express();
  registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git' });
  await request(app).post('/api/guests').send({ path: packageRoot }).expect(201);
  return { app };
};

describe('extension files by grant', () => {
  test('a grant opens the package, files the page fetches itself included, and keeps the page on its own path', async () => {
    const { app } = await installedPanel();
    const { grant } = (await request(app).post('/api/guests/frame-test/frame-grant').expect(200)).body;

    const html = await request(app).get(`/api/guest-files/${grant}/index.html`).set('Host', 'oc.example.com').expect(200);
    expect(html.headers['content-security-policy']).toMatch(/^sandbox allow-scripts; default-src 'none';/);
    expect(html.headers['content-security-policy']).toContain(`connect-src http://oc.example.com/api/guest-files/${grant}/`);
    expect(html.headers['content-security-policy']).toContain(`script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' 'self' http://oc.example.com/api/guest-files/${grant}/ data: blob:`);
    expect(html.headers['access-control-allow-origin']).toBe('null');
    // Nothing is appended: relative URLs resolve under the grant on their own.
    expect(html.text).toContain('src="main.js"');
    expect(html.text).not.toContain('oc_url_token');

    expect((await request(app).get(`/api/guest-files/${grant}/main.js`).expect(200)).text).toBe("fetch('data/items.json');");
    expect((await request(app).get(`/api/guest-files/${grant}/data/items.json`).expect(200)).text).toBe('[]');
  });

  test('a wrong grant or a path out of the package opens nothing', async () => {
    const { app } = await installedPanel();
    const { grant } = (await request(app).post('/api/guests/frame-test/frame-grant').expect(200)).body;

    await request(app).get(`/api/guest-files/${'a'.repeat(32)}/index.html`).expect(403);
    await request(app).get('/api/guest-files/frame-test/index.html').expect(403);
    await request(app).get(`/api/guest-files/${grant}/..%2Fsecret.txt`).expect(404);
    await request(app).get(`/api/guest-files/${grant}/../secret.txt`).expect(404);
  });

  test('OPENCHAMBER_GUEST_FRAME_INLINE answers inline only to a client that asks for it', async () => {
    const { app } = await installedPanel();
    process.env.OPENCHAMBER_GUEST_FRAME_INLINE = '1';
    try {
      const response = await request(app).post('/api/guests/frame-test/frame-grant?inline=1').expect(200);
      expect(response.body).toEqual({ inline: true });
      await request(app).post('/api/guests/not-installed/frame-grant?inline=1').expect(404);

      const legacy = await request(app).post('/api/guests/frame-test/frame-grant').expect(200);
      expect(legacy.body).toEqual({ grant: expect.any(String), expiresAt: expect.any(Number) });
      await request(app).get(`/api/guest-files/${legacy.body.grant}/index.html`).expect(200);
    } finally {
      delete process.env.OPENCHAMBER_GUEST_FRAME_INLINE;
    }

    const flagOff = await request(app).post('/api/guests/frame-test/frame-grant?inline=1').expect(200);
    expect(flagOff.body).toEqual({ grant: expect.any(String), expiresAt: expect.any(Number) });
    await request(app).get(`/api/guest-files/${flagOff.body.grant}/index.html`).expect(200);
  });

  test('only an installed extension with a page gets a grant, and removing it closes the grant', async () => {
    const { app } = await installedPanel();
    await request(app).post('/api/guests/not-installed/frame-grant').expect(404);
    const { grant } = (await request(app).post('/api/guests/frame-test/frame-grant').expect(200)).body;

    await request(app).delete('/api/guests/frame-test').expect(204);
    await request(app).get(`/api/guest-files/${grant}/index.html`).expect(404);
  });

  test('a tool-only extension with a frame can mint frame grants, serve assets, and use storage', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-tool-frame-grant-')); roots.push(root);
    const packageRoot = path.join(root, 'package');
    await fs.mkdir(path.join(packageRoot, 'tool'), { recursive: true });
    await fs.writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({
      name: 'tool-frame-only',
      version: '1.0.0',
      openchamber: {
        apiVersion: 1,
        contributes: {
          panel: { id: 'tool-frame-only', name: 'Tool Frame Only', icon: 'bar-chart-line' },
          tools: [{ match: 'metrics_*', output: 'frame', frame: { entry: 'tool/index.html', height: 200 } }],
        },
      },
    }));
    await fs.writeFile(path.join(packageRoot, 'tool', 'index.html'), '<script src="main.js"></script>');
    await fs.writeFile(path.join(packageRoot, 'tool', 'main.js'), 'void 0;');

    const app = express();
    registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git' });
    await request(app).post('/api/guests').send({ path: packageRoot }).expect(201);

    const { grant } = (await request(app).post('/api/guests/tool-frame-only/frame-grant').expect(200)).body;
    expect((await request(app).get(`/api/guest-files/${grant}/tool/index.html`).expect(200)).text).toContain('src="main.js"');
    expect((await request(app).get(`/api/guest-files/${grant}/tool/main.js`).expect(200)).text).toBe('void 0;');

    await request(app).put('/api/guests/tool-frame-only/capabilities')
      .send({ granted: ['toolFrames'], toolFrames: ['metrics_*'] })
      .expect(200);
    await request(app).post('/api/guests/tool-frame-only/storage')
      .send({ op: 'set', key: 'view', value: 'compact' })
      .expect(200);
    expect((await request(app).post('/api/guests/tool-frame-only/storage')
      .send({ op: 'get', key: 'view' })
      .expect(200)).body).toMatchObject({ found: true, value: 'compact' });
  });
});
