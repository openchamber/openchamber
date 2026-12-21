import { describe, expect, it } from 'vitest';

import { markHubRequest, setHubIdentifier } from '../upstreams/own-origin.js';
import { registerNotificationRoutes } from './routes.js';

const statusRoute = () => {
  const routes = new Map();
  registerNotificationRoutes({
    get: (route, handler) => routes.set(route, handler),
    post: () => {},
    delete: () => {},
  }, {
    getSessionStateSnapshot: () => ({ own: { status: 'busy' }, remote: { status: 'busy' } }),
    getPendingBlockingRequestsSnapshot: () => ({ own: { permissions: [] }, remote: { permissions: [] } }),
    getSessionContextSnapshot: () => ({ own: { state: 'measured' }, remote: { state: 'measured' } }),
    isRemoteSession: (sessionId) => sessionId === 'remote',
    remoteOriginOf: (sessionId) => sessionId === 'remote' ? 'a1b2c3d4e5f6' : undefined,
    isSessionStatusComplete: () => true,
  });
  return async (req, next = () => {}) => {
    let body = null;
    await routes.get('/api/sessions/status')(Object.assign(req, { headers: req.headers ?? {} }), { json: (value) => { body = value; } }, next);
    return body;
  };
};

describe('/api/sessions/status', () => {
  it('answers a hub and an own-origin read with this server\'s own sessions only', async () => {
    const read = statusRoute();
    const all = await read({ url: '/api/sessions/status' });
    expect(Object.keys(all.sessions)).toEqual(['own', 'remote']);
    const machine = await read({ url: '/api/sessions/status?machines=a1b2c3d4e5f6' });
    for (const values of [machine.sessions, machine.pending, machine.context]) expect(Object.keys(values)).toEqual(['remote']);
    expect((await read({ url: '/api/sessions/status?origin=own&machines=a1b2c3d4e5f6' })).sessions).toEqual({});

    const hubRequest = { url: '/api/sessions/status' };
    markHubRequest(hubRequest, 'hub-server-id');
    for (const own of [await read({ url: '/api/sessions/status?origin=own' }), await read(hubRequest)]) {
      expect(Object.keys(own.sessions)).toEqual(['own']);
      expect(Object.keys(own.pending)).toEqual(['own']);
      expect(Object.keys(own.context)).toEqual(['own']);
    }
  });

  it('leaves a read that names a machine\'s folder to the machine, and answers one naming a folder here', async () => {
    const read = statusRoute();
    const machineFolder = '/nodes/a1b2c3d4e5f6/home/me/repo';
    for (const req of [
      { url: '/api/sessions/status', headers: { 'x-opencode-directory': encodeURIComponent(machineFolder), 'x-opencode-directory-encoding': 'uri' } },
      { url: `/api/sessions/status?directory=${encodeURIComponent(machineFolder)}` },
    ]) {
      let passedOn = false;
      expect(await read(req, () => { passedOn = true; })).toBeNull();
      expect(passedOn).toBe(true);
    }
    expect(Object.keys((await read({ url: '/api/sessions/status', headers: { 'x-opencode-directory': '/home/me/repo' } })).sessions)).toEqual(['own', 'remote']);
  });

  it('answers a hub that names itself only by its bearer, before the route chain has marked it', async () => {
    const read = statusRoute();
    setHubIdentifier(async (req) => req.headers.authorization === 'Bearer oc_client_hub');
    try {
      expect(Object.keys((await read({ url: '/api/sessions/status', headers: { authorization: 'Bearer oc_client_hub' } })).sessions)).toEqual(['own']);
      expect(Object.keys((await read({ url: '/api/sessions/status', headers: { authorization: 'Bearer oc_client_phone' } })).sessions)).toEqual(['own', 'remote']);
    } finally {
      setHubIdentifier(null);
    }
  });
});
