import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { registerBehaviorConfigRoutes } from './behavior-config-routes.js';

const previous = process.env.OPENCODE_CONFIG;
let root;
let file;
let app;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-video-model-'));
  file = path.join(root, 'opencode.json');
  process.env.OPENCODE_CONFIG = file;
  app = express().use(express.json());
  registerBehaviorConfigRoutes(app, async () => ({ directory: root }), () => { throw new Error('unused'); });
});

afterEach(() => {
  if (previous === undefined) delete process.env.OPENCODE_CONFIG;
  else process.env.OPENCODE_CONFIG = previous;
  fs.rmSync(root, { recursive: true, force: true });
});

it('saves, reads back and clears a model whose ID has slashes, keeping sibling settings', async () => {
  const initial = { model: 'p/chat', experimental: { mcp_apps: true, video_generate: { duration: 8 } } };
  fs.writeFileSync(file, JSON.stringify(initial));
  const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const model = 'openrouter/minimax/hailuo-3';

  for (const body of [{}, { model: 'p' }, { model: 'p/m#fast' }, { model: 'p/{env:KEY}' }, { model: 'p\u0000/m' }, { model, enabled: true }]) {
    await request(app).put('/api/config/video-model').send(body).expect(400);
  }
  expect(saved()).toEqual(initial);

  await request(app).put('/api/config/video-model').send({ model }).expect(200);
  expect(saved()).toEqual({ ...initial, experimental: { mcp_apps: true, video_generate: { duration: 8, model } } });
  expect((await request(app).get('/api/config/video-model').expect(200)).body).toEqual({ model, disabled: false });

  await request(app).put('/api/config/video-model').send({ model: null }).expect(200);
  expect(saved()).toEqual(initial);
});
