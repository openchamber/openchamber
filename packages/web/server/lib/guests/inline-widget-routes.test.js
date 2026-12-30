import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { registerInlineWidgetRoutes } from './inline-widget-routes.js';

const installed = {
  id: 'ci', name: 'CI', icon: 'apps', packageRoot: '/pkg', enabled: true, storageId: 'install-1', version: '1.0.0', revision: 0,
  service: { entry: 'service/main.js', runtime: 'host' },
  inlineWidgets: [{ name: 'CiRun', description: 'A CI run', args: ['id'], content: { path: '/widgets/run' } }],
  capabilityGrants: ['service', 'inlineWidgets'],
};
const drawnFrom = { storageId: 'install-1', version: '1.0.0' };

const harness = () => {
  const state = { guest: installed };
  const called = [];
  const app = express();
  registerInlineWidgetRoutes(app, {
    persistPath: '/data', panelIdleStopMs: 1_000, loadGuest: async () => state.guest,
    callService: async ({ path, body }) => { called.push({ path, body }); return { status: 200, body: '{"parts":[{"text":"passed"}]}' }; },
  });
  const post = (route, body) => request(app).post(`/api/guests/ci/inline-widgets/${route}`).send({ name: 'CiRun', args: { id: '7' }, ...body });
  return { state, called, post };
};

describe('inline widget routes', () => {
  it('serve the installation the window drew from, and do not tell the service about it', async () => {
    const { called, post } = harness();
    expect((await post('content', { installation: drawnFrom }).expect(200)).body).toEqual({ widget: { parts: [{ text: 'passed' }] } });
    await post('action', { installation: drawnFrom, path: '/rerun', body: { id: '7' } }).expect(200);
    expect(called).toEqual([{ path: '/widgets/run', body: '{"name":"CiRun","args":{"id":"7"}}' }, { path: '/rerun', body: '{"id":"7"}' }]);
  });

  it.each([
    ['a reinstall', { storageId: 'install-2' }],
    ['an update', { version: '1.0.1' }],
    ['a replacement that kept the storage and version', { revision: 1 }],
  ])('refuse a widget drawn before %s, without calling the service', async (_name, change) => {
    const { state, called, post } = harness();
    state.guest = { ...installed, ...change };
    await post('content', { installation: drawnFrom }).expect(404);
    await post('action', { installation: drawnFrom, path: '/rerun' }).expect(404);
    expect(called).toEqual([]);
    await post('action', { installation: { ...drawnFrom, ...change }, path: '/rerun' }).expect(200);
  });

  it('refuse a request that names no installation', async () => {
    const { called, post } = harness();
    await post('content', {}).expect(400);
    await post('action', { path: '/rerun' }).expect(400);
    expect(called).toEqual([]);
  });
});
