import express from 'express';
import request from 'supertest';
import { describe, expect, test } from 'vitest';

import { registerMaduoduoLicenseRoutes } from './routes.js';

const makeApp = (runtime) => {
  const app = express();
  registerMaduoduoLicenseRoutes(app, { runtime });
  return app;
};

const makeRuntime = (overrides = {}) => ({
  describe: () => ({
    license: { state: 'missing' },
    quota: { date: '2026-12-08', started: 3 },
    limit: 20,
  }),
  getFingerprint: () => 'device-fingerprint',
  importLicenseContent: () => ({ state: 'valid', expiresAt: '2999-01-01T00:00:00Z' }),
  importLicense: () => ({ state: 'valid', expiresAt: null }),
  ...overrides,
});

describe('license routes', () => {
  test('returns 404 when license management is disabled', async () => {
    const app = makeApp(null);
    expect((await request(app).get('/api/license/status')).status).toBe(404);
    expect((await request(app).get('/api/license/fingerprint')).status).toBe(404);
    expect((await request(app).post('/api/license/import').send({ content: 'x', name: 'a.lic' })).status).toBe(404);
  });

  test('reports license, quota and limit', async () => {
    const response = await request(makeApp(makeRuntime())).get('/api/license/status');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      license: { state: 'missing' },
      quota: { date: '2026-12-08', started: 3 },
      limit: 20,
    });
  });

  test('returns the machine fingerprint and surfaces licensor failures', async () => {
    const ok = await request(makeApp(makeRuntime())).get('/api/license/fingerprint');
    expect(ok.body).toEqual({ fingerprint: 'device-fingerprint' });

    const failing = makeRuntime({ getFingerprint: () => { throw new Error('licensor failed'); } });
    const failure = await request(makeApp(failing)).get('/api/license/fingerprint');
    expect(failure.status).toBe(500);
    expect(failure.body.error).toBe('licensor failed');
  });

  test('imports license content and reports verification failures as 400', async () => {
    const imported = await request(makeApp(makeRuntime()))
      .post('/api/license/import')
      .send({ name: 'customer.lic', content: 'signed-license' });
    expect(imported.status).toBe(200);
    expect(imported.body.license).toMatchObject({ state: 'valid' });
    expect(imported.body.license.expiresAt).toBe('2999-01-01T00:00:00Z');

    const rejected = makeRuntime({
      importLicenseContent: () => { throw new Error('Only .LICENSE, .LIC and .TXT license files are supported'); },
    });
    const failure = await request(makeApp(rejected))
      .post('/api/license/import')
      .send({ name: 'customer.json', content: 'signed-license' });
    expect(failure.status).toBe(400);
    expect(failure.body.error).toContain('Only .LICENSE');
  });

  test('imports a license from a server-side path', async () => {
    const imported = await request(makeApp(makeRuntime()))
      .post('/api/license/import')
      .send({ path: '/tmp/customer.lic' });
    expect(imported.status).toBe(200);
    expect(imported.body.license).toMatchObject({ state: 'valid', expiresAt: null });
  });
});
