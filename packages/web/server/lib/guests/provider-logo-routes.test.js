import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { GUEST_ICON_PACK_IMAGE_BYTES_MAX, GUEST_ICON_PACK_IMAGE_SIDE_MAX, GUEST_ICON_PACK_MANIFEST_BYTES_MAX } from '@openchamber/sdk';
import { hasAvailableGuestIcon } from './catalog.js';
import { extensionsPersistPath } from './persist.js';
import { registerGuestRoutes } from './routes.js';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path fill="currentColor" d="M0 0h1v1z"/></svg>';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64');
const WIDE_PNG = Buffer.from(PNG);
WIDE_PNG.writeUInt32BE(GUEST_ICON_PACK_IMAGE_SIDE_MAX + 1, 16);

const roots = [];
const stops = [];
afterEach(async () => {
  for (const stop of stops.splice(0)) stop();
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const packageRoutes = async ({ iconPacks, extraFiles = {}, routeOptions = {}, capabilities } = {}) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-logo-routes-')));
  roots.push(root);
  const packageRoot = path.join(root, 'logos');
  await fs.mkdir(packageRoot);
  await fs.writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({
    name: 'logos', version: '1.0.0',
    openchamber: { apiVersion: 1, contributes: {
      panel: { id: 'logos', name: 'Logos', icon: 'cup', ...(capabilities && { entry: 'index.html' }) },
      providerLogos: { acme: 'acme.svg', other: 'acme.png' }, iconPacks, capabilities,
    } },
  }));
  await fs.writeFile(path.join(packageRoot, 'acme.svg'), SVG);
  await fs.writeFile(path.join(packageRoot, 'acme.png'), 'png-bytes');
  if (capabilities) await fs.writeFile(path.join(packageRoot, 'index.html'), '<!doctype html>');
  for (const [file, bytes] of Object.entries(extraFiles)) {
    const destination = path.join(packageRoot, file);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, bytes);
  }
  const app = express();
  const { stopPackageWatch } = registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git', onGuestsChanged: () => {}, ...routeOptions });
  stops.push(stopPackageWatch);
  return { app, packageRoot, root, install: () => request(app).post('/api/guests').send({ path: packageRoot }) };
};

const installed = async (options) => {
  const { app, install } = await packageRoutes(options);
  await install().expect(201);
  return app;
};

const text = (req) => req.buffer(true).parse((res, done) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks).toString('utf8')));
});

describe('an extension\'s provider logo on the asset route', () => {
  it('colours an SVG for the theme it is asked for and keeps it inert', async () => {
    const app = await installed();

    const dark = await text(request(app).get('/api/guests/logos/acme.svg?theme=dark')).expect(200);
    expect(dark.body).toContain('#f5f5f5');
    expect(dark.headers['content-security-policy']).toContain('sandbox');
    const light = await text(request(app).get('/api/guests/logos/acme.svg?theme=light')).expect(200);
    expect(light.body).toContain('#111111');
  });

  it('leaves everything else as the package shipped it', async () => {
    const app = await installed();

    expect((await text(request(app).get('/api/guests/logos/acme.svg')).expect(200)).body).toBe(SVG);
    expect((await text(request(app).get('/api/guests/logos/acme.svg?theme=sepia')).expect(200)).body).toBe(SVG);
    expect((await text(request(app).get('/api/guests/logos/acme.svg?theme=dark&theme=light')).expect(200)).body).toBe(SVG);
    expect((await text(request(app).get('/api/guests/logos/acme.png?theme=dark')).expect(200)).body).toBe('png-bytes');
  });
});

it('lists icon packs with extension-relative paths and serves their PNGs without a frame', async () => {
  const color = { id: 'color', name: 'Color', icons: { cat: 'images/cat.png' }, details: { cat: 'detail.png' } };
  const mono = { id: 'mono', name: 'Monochrome', tint: true, icons: { cat: 'cat.png' } };
  const app = await installed({
    iconPacks: ['packs/color.json', 'mono/pack.json'],
    extraFiles: {
      'packs/color.json': JSON.stringify(color),
      'packs/images/cat.png': PNG,
      'packs/detail.png': PNG,
      'mono/pack.json': JSON.stringify(mono),
      'mono/cat.png': PNG,
    },
  });
  const { body: { guests: [guest] } } = await request(app).get('/api/guests').expect(200);
  expect(guest.iconPacks).toEqual([
    { ...color, icons: { cat: 'packs/images/cat.png' }, details: { cat: 'packs/detail.png' } },
    { ...mono, icons: { cat: 'mono/cat.png' } },
  ]);
  const pngResponse = await request(app).get('/api/guests/logos/packs/detail.png').expect(200).expect('Content-Type', 'image/png');
  expect(pngResponse.body).toEqual(PNG);
  expect(pngResponse.headers['content-security-policy']).toContain('sandbox');
});

const pack = { id: 'color', name: 'Color', icons: { cat: 'cat.png' } };

it.each([
  ['missing manifest', {}],
  ['oversized manifest', { 'pack.json': ' '.repeat(GUEST_ICON_PACK_MANIFEST_BYTES_MAX + 1) }],
  ['duplicate pack id', { 'pack.json': JSON.stringify(pack), 'duplicate.json': JSON.stringify(pack), 'cat.png': PNG }],
  ['outside path', { 'pack.json': JSON.stringify({ ...pack, icons: { cat: '../cat.png' } }) }],
  ['missing detail', { 'pack.json': JSON.stringify({ ...pack, details: { cat: 'detail.png' } }), 'cat.png': PNG }],
  ['a PNG wider than the limit', { 'pack.json': JSON.stringify(pack), 'cat.png': WIDE_PNG }],
  ['non-PNG bytes', { 'pack.json': JSON.stringify(pack), 'cat.png': SVG }],
  ['oversized PNG', { 'pack.json': JSON.stringify(pack), 'cat.png': Buffer.concat([PNG, Buffer.alloc(GUEST_ICON_PACK_IMAGE_BYTES_MAX)]) }],
])('refuses a package with %s at installation', async (_name, extraFiles) => {
  const iconPacks = extraFiles['duplicate.json'] ? ['pack.json', 'duplicate.json'] : ['pack.json'];
  const { app, install } = await packageRoutes({ iconPacks, extraFiles });
  expect((await install().expect(400)).body.error).toBe('invalid-manifest');
  expect((await request(app).get('/api/guests').expect(200)).body.guests).toEqual([]);
});

it('refuses an icon pack image that resolves outside its package', async () => {
  const { root, packageRoot, install } = await packageRoutes({ iconPacks: ['pack.json'], extraFiles: { 'pack.json': JSON.stringify(pack) } });
  const outside = path.join(root, 'cat.png');
  await fs.writeFile(outside, PNG);
  await fs.symlink(outside, path.join(packageRoot, 'cat.png'), 'file');
  expect((await install().expect(400)).body.error).toBe('invalid-manifest');
});

it.each([
  ['joined length', Array(4).fill('p'.repeat(100)).join('/'), `${'z'.repeat(97)}.png`],
  ['joined depth', 'p/'.repeat(9).slice(0, -1), `${'z/'.repeat(8)}detail.png`],
  ['hidden detail segment', 'pack', 'art/.detail/cat.png'],
])('refuses a detail PNG outside machine file path limits by %s', async (_reason, folder, detail) => {
  const manifest = `${folder}/pack.json`;
  const { install } = await packageRoutes({
    iconPacks: [manifest],
    extraFiles: {
      [manifest]: JSON.stringify({ ...pack, details: { cat: detail } }),
      [`${folder}/cat.png`]: PNG,
      [`${folder}/${detail}`]: PNG,
    },
  });
  expect((await install().expect(400)).body).toMatchObject({
    error: 'invalid-manifest', reason: 'Invalid or duplicate icon pack manifest.',
  });
});

it('uses the installed guest grants, enabled state and icons when validating a pick', async () => {
  const { app, root, install } = await packageRoutes({
    iconPacks: ['pack.json'], extraFiles: { 'pack.json': JSON.stringify(pack), 'cat.png': PNG },
    capabilities: ['model'],
  });
  await install().expect(201);
  const persistPath = extensionsPersistPath(root);
  const available = (iconId) => hasAvailableGuestIcon(persistPath, 'logos', 'color', iconId);
  expect(await available('cat')).toBe(false);
  await request(app).put('/api/guests/logos/capabilities').send({ granted: ['model'] }).expect(200);
  expect(await available('cat')).toBe(true);
  expect(await available('dog')).toBe(false);
  expect(await available('constructor')).toBe(false);
  await request(app).put('/api/guests/logos/enabled').send({ enabled: false }).expect(200);
  expect(await available('cat')).toBe(false);
  await fs.writeFile(persistPath, '{broken');
  await expect(available('cat')).rejects.toThrow();
});
