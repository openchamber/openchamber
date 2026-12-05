import { describe, expect, it } from 'vitest';

import { markHubRequest } from '../upstreams/own-origin.js';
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
    isSessionStatusComplete: () => true,
  });
  return async (req) => {
    let body = null;
    await routes.get('/api/sessions/status')(Object.assign(req, { headers: {} }), { json: (value) => { body = value; } });
    return body;
  };
};

describe('/api/sessions/status', () => {
  it('answers a hub and an own-origin read with this server\'s own sessions only', async () => {
    const read = statusRoute();
    const all = await read({ url: '/api/sessions/status' });
    expect(Object.keys(all.sessions)).toEqual(['own', 'remote']);

    const hubRequest = { url: '/api/sessions/status' };
    markHubRequest(hubRequest, 'hub-server-id');
    for (const own of [await read({ url: '/api/sessions/status?origin=own' }), await read(hubRequest)]) {
      expect(Object.keys(own.sessions)).toEqual(['own']);
      expect(Object.keys(own.pending)).toEqual(['own']);
      expect(Object.keys(own.context)).toEqual(['own']);
    }
  });
});
