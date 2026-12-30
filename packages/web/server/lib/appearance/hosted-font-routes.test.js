import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fsPromises from 'node:fs/promises';
import http from 'node:http';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';

import { registerCommonRequestMiddleware } from '../server-frame/common-request-middleware.js';
import { registerHostedFontRoutes } from './hosted-font-routes.js';

const MAGIC = {
  woff2: [0x77, 0x4f, 0x46, 0x32],
  woff: [0x77, 0x4f, 0x46, 0x46],
  ttf: [0x00, 0x01, 0x00, 0x00],
  otf: [0x4f, 0x54, 0x54, 0x4f],
};
const APPLE_TTF_MAGIC = [0x74, 0x72, 0x75, 0x65];
const fontBytes = (format, extra = 8) => Buffer.from([...MAGIC[format], ...Array(extra).fill(0)]);

const bindHandle = (handle, write) => new Proxy(handle, {
  get(target, property) {
    if (property === 'write') return write;
    const value = target[property];
    return value instanceof Function ? value.bind(target) : value;
  },
});

describe('hosted font routes', () => {
  let dataDir;
  let app;
  let unauthenticatedBody;

  const createApp = (fontFs = fsPromises) => {
    const next = express();
    registerCommonRequestMiddleware(next, { express });
    next.use('/api', (req, res, done) => {
      if (req.headers.authorization === 'Bearer test-token') return done();
      unauthenticatedBody = req.body;
      return res.status(401).json({ error: 'UI authentication required' });
    });
    registerHostedFontRoutes(next, {
      fsPromises: fontFs,
      path,
      crypto,
      openchamberDataDir: dataDir,
      now: () => 1234,
    });
    return next;
  };

  beforeEach(async () => {
    dataDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'hosted-fonts-'));
    unauthenticatedBody = null;
    const streamingReadFs = Object.assign(Object.create(fsPromises), {
      readFile: async (target, ...args) => {
        if (/\.(?:woff2?|ttf|otf)$/i.test(String(target))) throw new Error('Font files must be streamed');
        return fsPromises.readFile(target, ...args);
      },
    });
    app = createApp(streamingReadFs);
  });

  afterEach(async () => {
    await fsPromises.rm(dataDir, { recursive: true, force: true });
  });

  const authenticated = () => request(app).get('/api/appearance/fonts').set('Authorization', 'Bearer test-token');
  const uploadTo = (target, name, bytes) => request(target)
    .post('/api/appearance/fonts')
    .set('Authorization', 'Bearer test-token')
    .set('Content-Type', 'application/octet-stream')
    .set('x-openchamber-font-name', encodeURIComponent(name))
    .send(bytes);
  const upload = (name, bytes) => uploadTo(app, name, bytes);
  const storedNames = () => fsPromises.readdir(path.join(dataDir, 'hosted-fonts')).catch(() => []);
  const temporaryNames = async () => (await storedNames()).filter((name) => name.endsWith('.tmp'));

  it('keeps list, streaming upload, streaming read and delete behind API authentication', async () => {
    await request(app).get('/api/appearance/fonts').expect(401);
    await request(app)
      .post('/api/appearance/fonts')
      .set('Content-Type', 'application/octet-stream')
      .set('x-openchamber-font-name', 'Private.woff2')
      .send(fontBytes('woff2', 1024 * 1024))
      .expect(401);
    expect(unauthenticatedBody).toBeUndefined();

    const created = await upload('Demo Mono.woff2', fontBytes('woff2')).expect(201);
    expect(created.body.font).toMatchObject({
      id: expect.stringMatching(/^[a-f0-9]{32}$/),
      name: 'Demo Mono.woff2',
      family: 'Demo Mono',
      format: 'woff2',
      size: 12,
      uploadedAt: 1234,
    });
    await authenticated().expect(200, { fonts: [created.body.font] });

    const served = await request(app)
      .get(`/api/appearance/fonts/${created.body.font.id}/file`)
      .set('Authorization', 'Bearer test-token')
      .expect(200);
    expect(served.headers['content-type']).toMatch(/^font\/woff2/);
    expect(served.headers['content-length']).toBe('12');
    expect(served.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(served.body)).toEqual(fontBytes('woff2'));

    await request(app)
      .delete(`/api/appearance/fonts/${created.body.font.id}`)
      .set('Authorization', 'Bearer test-token')
      .expect(200, { removed: true });
    await request(app)
      .get(`/api/appearance/fonts/${created.body.font.id}/file`)
      .set('Authorization', 'Bearer test-token')
      .expect(404);
    await authenticated().expect(200, { fonts: [] });
  });

  it.each(Object.keys(MAGIC))('accepts a valid %s upload', async (format) => {
    const response = await upload(`Sample Display.${format}`, fontBytes(format)).expect(201);
    expect(response.body.font.format).toBe(format);
  });

  it('accepts the Apple TrueType signature for a TTF file', async () => {
    const response = await upload('Apple TrueType.ttf', Buffer.from([...APPLE_TTF_MAGIC, 0, 0, 0, 0])).expect(201);
    expect(response.body.font.format).toBe('ttf');
  });

  it('streams a valid font larger than 25 MiB in both directions', async () => {
    const bytes = Buffer.alloc(25 * 1024 * 1024 + 1024, 0x5a);
    Buffer.from(MAGIC.woff2).copy(bytes, 0);
    const created = await upload('Large Display.woff2', bytes).expect(201);
    expect(created.body.font.size).toBe(bytes.length);
    const served = await request(app)
      .get(`/api/appearance/fonts/${created.body.font.id}/file`)
      .set('Authorization', 'Bearer test-token')
      .expect(200);
    expect(served.headers['content-length']).toBe(String(bytes.length));
    expect(Buffer.from(served.body)).toEqual(bytes);
  });

  it('stores more than 32 fonts', async () => {
    for (let index = 0; index < 33; index += 1) {
      await upload(`Font ${index}.woff2`, fontBytes('woff2')).expect(201);
    }
    const listed = await authenticated().expect(200);
    expect(listed.body.fonts).toHaveLength(33);
  });

  it('rejects empty, mismatched, unsupported and unsafe uploads without temporary files', async () => {
    await upload('Empty.woff2', Buffer.alloc(0)).expect(400, { error: 'Font file is empty' });
    await upload('Fake.woff2', fontBytes('woff')).expect(400, { error: 'Font file contents do not match its extension' });
    await upload('Fake.exe', fontBytes('woff2')).expect(400, { error: 'Font must be WOFF2, WOFF, TTF or OTF' });
    await upload('../escape.woff2', fontBytes('woff2')).expect(400, { error: 'A safe font file name is required' });
    await upload('nested\\escape.woff2', fontBytes('woff2')).expect(400, { error: 'A safe font file name is required' });
    expect(await storedNames()).toEqual([]);
  });

  it('cleans the temporary file when a streamed disk write fails', async () => {
    const failingFs = Object.assign(Object.create(fsPromises), {
      open: async (target, flags, mode) => {
        const handle = await fsPromises.open(target, flags, mode);
        return String(target).includes('.upload-')
          ? bindHandle(handle, async () => { throw new Error('disk failed'); })
          : handle;
      },
    });
    const failingApp = createApp(failingFs);
    await uploadTo(failingApp, 'Write Failure.woff2', fontBytes('woff2')).expect(500, { error: 'Failed to store hosted font' });
    expect(await temporaryNames()).toEqual([]);
    expect(await storedNames()).toEqual([]);
  });

  it('cleans the temporary file when the client interrupts the stream', async () => {
    let signalOpened;
    const opened = new Promise((resolve) => { signalOpened = resolve; });
    let signalCleaned;
    const cleaned = new Promise((resolve) => { signalCleaned = resolve; });
    const abortFs = Object.assign(Object.create(fsPromises), {
      open: async (target, flags, mode) => {
        const handle = await fsPromises.open(target, flags, mode);
        if (String(target).includes('.upload-')) signalOpened();
        return handle;
      },
      unlink: async (target) => {
        await fsPromises.unlink(target);
        if (String(target).includes('.upload-')) signalCleaned();
      },
    });
    const server = createApp(abortFs).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = z.object({ port: z.number().int().positive() }).parse(server.address());
    const outgoing = http.request({
      host: '127.0.0.1',
      port: address.port,
      path: '/api/appearance/fonts',
      method: 'POST',
      headers: {
        authorization: 'Bearer test-token',
        'content-type': 'application/octet-stream',
        'content-length': String(8 * 1024 * 1024),
        'x-openchamber-font-name': encodeURIComponent('Interrupted.woff2'),
      },
    });
    const requestEnded = new Promise((resolve) => {
      outgoing.on('error', resolve);
      outgoing.on('close', resolve);
    });
    outgoing.write(fontBytes('woff2', 1024 * 1024));
    await opened;
    outgoing.destroy();
    await Promise.all([requestEnded, cleaned]);
    expect(await temporaryNames()).toEqual([]);
    expect((await storedNames()).filter((name) => !name.endsWith('.tmp'))).toEqual([]);
    await new Promise((resolve) => server.close(resolve));
  });

  it('refuses path-like IDs', async () => {
    await request(app)
      .get('/api/appearance/fonts/not-a-safe-id/file')
      .set('Authorization', 'Bearer test-token')
      .expect(400, { error: 'Invalid hosted font ID' });
    await request(app)
      .delete('/api/appearance/fonts/not-a-safe-id')
      .set('Authorization', 'Bearer test-token')
      .expect(400, { error: 'Invalid hosted font ID' });
  });

  it('stays available in enterprise mode because bytes remain on this server', async () => {
    const previous = process.env.OPENCHAMBER_ENTERPRISE;
    process.env.OPENCHAMBER_ENTERPRISE = '1';
    try {
      await upload('Private Network.woff2', fontBytes('woff2')).expect(201);
      const response = await authenticated().expect(200);
      expect(response.body.fonts.map((font) => font.name)).toEqual(['Private Network.woff2']);
    } finally {
      if (previous === undefined) delete process.env.OPENCHAMBER_ENTERPRISE;
      else process.env.OPENCHAMBER_ENTERPRISE = previous;
    }
  });
});
