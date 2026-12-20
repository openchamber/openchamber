import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';

import { GUEST_REQUEST_RESPONSE_MAX, GUEST_SERVICE_BYTES_MAX } from '@openchamber/sdk';
import { decodeServiceTransfer, encodeServiceTransfer, SERVICE_TRANSFER_HEAD_MAX } from '@openchamber/sdk/schemas';

import { registerGuestRoutes } from './routes.js';
import { writeExtensionStore } from './persist.js';
import { stopAllGuestServices } from './service.js';

const id = 'archiver';
const roots = [];
afterEach(async () => {
  await stopAllGuestServices();
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const service = `
import { createHash } from 'node:crypto';
import http from 'node:http';
const slow = Promise.withResolvers();
const dropped = Promise.withResolvers();
http.createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer ' + process.env.OPENCHAMBER_SERVICE_TOKEN) { res.writeHead(401); res.end(); return; }
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/health') { res.writeHead(200); res.end('ok'); return; }
  if (url.pathname === '/locale') { res.writeHead(200); res.end(req.headers['x-openchamber-locale']); return; }
  if (url.pathname === '/slow') { slow.resolve(); res.on('close', () => dropped.resolve()); return; }
  if (url.pathname === '/slow-started') { slow.promise.then(() => res.end('started')); return; }
  if (url.pathname === '/slow-dropped') { dropped.promise.then(() => res.end('dropped')); return; }
  if (url.pathname === '/make') {
    res.writeHead(Number(url.searchParams.get('status') ?? 200), { 'Content-Type': 'application/zip' });
    res.end(Buffer.alloc(Number(url.searchParams.get('size')), 0xfe));
    return;
  }
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      method: req.method, size: body.length, type: req.headers['content-type'] ?? null,
      sha256: createHash('sha256').update(body).digest('hex'), tag: url.searchParams.get('tag'),
    }));
  });
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
`;

const fixture = async ({ allowed = true } = {}) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-transfer-'));
  roots.push(root);
  const data = path.join(root, 'data');
  const persistPath = path.join(data, 'extensions.json');
  const packageRoot = path.join(root, id);
  await fs.mkdir(path.join(packageRoot, 'panel'), { recursive: true });
  await fs.writeFile(path.join(packageRoot, 'panel/index.html'), '<script src="main.js"></script>');
  await fs.writeFile(path.join(packageRoot, 'panel/main.js'), '');
  await fs.writeFile(path.join(packageRoot, 'service.mjs'), service);
  await fs.writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({
    name: id, version: '1.0.0', type: 'module',
    openchamber: { apiVersion: 1, contributes: {
      panel: { id, name: 'Archiver', icon: 'puzzle', entry: 'panel/index.html' },
      service: { runtime: 'host', entry: 'service.mjs' },
    } },
  }));
  await writeExtensionStore(persistPath, { paths: [packageRoot], sources: {}, capabilityGrants: {} });
  const app = express();
  registerGuestRoutes(app, { openchamberDataDir: data, openchamberVersion: '1.23.2', resolveGitBinaryForSpawn: () => 'git', resolveOptionalProjectDirectory: () => ({ directory: root }) });
  const api = request(app);
  if (allowed) await api.put(`/api/guests/${id}/capabilities`).send({ granted: ['service'] }).expect(200);
  return api;
};

const frame = (head, bytes) => Buffer.concat(encodeServiceTransfer(head, bytes));
const transfer = (api, body, query = {}) => api.post(`/api/guests/${id}/service/transfer`)
  .query(query)
  .set('Content-Type', 'application/octet-stream')
  .buffer(true)
  .parse((res, done) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => done(null, Buffer.concat(chunks)));
  })
  .send(body);
const answer = (response) => {
  const decoded = decodeServiceTransfer(response.body);
  return { status: decoded.head.status, bytes: Buffer.from(decoded.bytes) };
};
const randomBytes = (size) => {
  const bytes = new Uint8Array(size);
  for (let index = 0; index < size; index += 1) bytes[index] = (index * 131 + (index >>> 8)) & 0xff;
  return bytes;
};

describe('bytes between a panel and its service', () => {
  test('the service receives the panel\'s bytes unchanged and its text answer comes back', async () => {
    const api = await fixture();
    const bytes = randomBytes(3 * 1024 * 1024 + 7);
    const response = await transfer(api, frame({ method: 'PUT', path: '/import', query: { tag: 'zip' }, bytes: true }, bytes)).expect(200);
    const { status, bytes: body } = answer(response);
    expect(status).toBe(200);
    expect(JSON.parse(body.toString('utf8'))).toEqual({
      method: 'PUT', size: bytes.byteLength, type: 'application/octet-stream',
      sha256: createHash('sha256').update(bytes).digest('hex'), tag: 'zip',
    });
  });

  test('the service hears the language of the window that asked, on both routes', async () => {
    const api = await fixture();
    const bytes = answer(await transfer(api, frame({ method: 'GET', path: '/locale', responseType: 'bytes' }), { locale: 'uk' }).expect(200));
    expect(bytes.bytes.toString('utf8')).toBe('uk');
    const text = await api.post(`/api/guests/${id}/service/request`).query({ locale: 'es' }).send({ method: 'GET', path: '/locale' }).expect(200);
    expect(text.body.body).toBe('es');
  });

  test('the panel receives the service\'s bytes unchanged, with the service\'s status', async () => {
    const api = await fixture();
    const response = await transfer(api, frame({ method: 'GET', path: '/make', query: { size: '2000003', status: '203' }, responseType: 'bytes' })).expect(200);
    const { status, bytes } = answer(response);
    expect(status).toBe(203);
    expect(bytes.equals(Buffer.alloc(2_000_003, 0xfe))).toBe(true);
  });

  test('an empty file and a text body both reach the service', async () => {
    const api = await fixture();
    const empty = answer(await transfer(api, frame({ method: 'POST', path: '/import', bytes: true }, new Uint8Array(0))).expect(200));
    expect(JSON.parse(empty.bytes.toString('utf8'))).toMatchObject({ size: 0, type: 'application/octet-stream' });
    const text = answer(await transfer(api, frame({ method: 'POST', path: '/export', body: '{"session":"a"}', responseType: 'bytes' })).expect(200));
    expect(JSON.parse(text.bytes.toString('utf8'))).toMatchObject({ size: 15, type: 'application/json' });
  });

  test('an answer over the limit is refused whole, for bytes and for text', async () => {
    const api = await fixture();
    const tooManyBytes = await transfer(api, frame({ method: 'GET', path: '/make', query: { size: String(GUEST_SERVICE_BYTES_MAX + 1) }, responseType: 'bytes' })).expect(502);
    expect(JSON.parse(tooManyBytes.body.toString('utf8')).error).toBe('RESPONSE_TOO_LARGE');
    const tooMuchText = await transfer(api, frame({ method: 'GET', path: '/make', query: { size: String(GUEST_REQUEST_RESPONSE_MAX + 1) } })).expect(502);
    expect(JSON.parse(tooMuchText.body.toString('utf8')).error).toBe('RESPONSE_TOO_LARGE');
    const atLimit = answer(await transfer(api, frame({ method: 'GET', path: '/make', query: { size: String(GUEST_SERVICE_BYTES_MAX) }, responseType: 'bytes' })).expect(200));
    expect(atLimit.bytes.byteLength).toBe(GUEST_SERVICE_BYTES_MAX);
  });

  test('a body over the limit, a broken frame and stray bytes never reach the service', async () => {
    const api = await fixture();
    await api.post(`/api/guests/${id}/service/transfer`)
      .set('Content-Type', 'application/octet-stream')
      .set('Content-Length', String(4 + SERVICE_TRANSFER_HEAD_MAX + GUEST_SERVICE_BYTES_MAX + 1))
      .expect(413);
    await api.post(`/api/guests/${id}/service/transfer`).send({ method: 'GET', path: '/make' }).expect(415);
    await transfer(api, Buffer.from([0, 0, 0, 9, 1, 2])).expect(400);
    await transfer(api, frame({ method: 'GET', path: '/make', bytes: true }, randomBytes(4))).expect(400);
    await transfer(api, frame({ method: 'PUT', path: '/import', body: 'text', bytes: true }, randomBytes(4))).expect(400);
    await transfer(api, frame({ method: 'PUT', path: '/import' }, randomBytes(4))).expect(400);
    await transfer(api, frame({ method: 'PUT', path: 'https://example.com/x', bytes: true }, randomBytes(4))).expect(400);
  });

  test('a panel that stops waiting ends the service call too', async () => {
    const api = await fixture();
    const waiting = transfer(api, frame({ method: 'GET', path: '/slow', responseType: 'bytes' }));
    const gaveUp = waiting.then(() => 'answered', () => 'gave up');
    expect(answer(await transfer(api, frame({ method: 'GET', path: '/slow-started' })).expect(200)).bytes.toString()).toBe('started');
    waiting.abort();
    expect(await gaveUp).toBe('gave up');
    expect(answer(await transfer(api, frame({ method: 'GET', path: '/slow-dropped' })).expect(200)).bytes.toString()).toBe('dropped');
  });

  test('a service the user has not allowed gets nothing', async () => {
    const api = await fixture({ allowed: false });
    const refused = await transfer(api, frame({ method: 'PUT', path: '/import', bytes: true }, randomBytes(16))).expect(400);
    expect(JSON.parse(refused.body.toString('utf8')).error).toBe('NO_SERVICE');
    await api.post('/api/guests/unknown/service/transfer').set('Content-Type', 'application/octet-stream')
      .send(frame({ method: 'GET', path: '/make' })).expect(404);
  });
});
