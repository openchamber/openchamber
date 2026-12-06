import { EventEmitter } from 'node:events';
import http from 'node:http';

import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hubServerIdOfRequest, isOwnOriginRequest } from '../upstreams/own-origin.js';
import { createNoTransitGuard, skipRemotesForHub } from './no-transit.js';

const HUB_TOKEN = `oc_client_${'h'.repeat(40)}`;
const PHONE_TOKEN = `oc_client_${'p'.repeat(40)}`;

const guard = createNoTransitGuard({
  hubOfToken: async (token) => (token === HUB_TOKEN ? { hubServerId: 'hub-server-id-0001' } : null),
  marksHub: (method, pathname) => method === 'POST' && pathname.endsWith('/prompt'),
});

let server;
let base;

beforeAll(async () => {
  const app = express();
  app.use(guard.middleware);
  app.use(skipRemotesForHub((req, res, next) => {
    res.setHeader('x-passed-remotes', '1');
    next();
  }));
  app.use((req, res) => res.json({ own: isOwnOriginRequest(req), hub: hubServerIdOfRequest(req) }));
  server = await new Promise((resolve) => {
    const started = http.createServer(app);
    started.listen(0, '127.0.0.1', () => resolve(started));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); });
});

const get = async (path, token, init = {}) => {
  const headers = { ...init.headers };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${base}${path}`, { ...init, headers });
  return { status: response.status, remotes: response.headers.get('x-passed-remotes') === '1', body: await response.json() };
};

describe('no transit', () => {
  it('refuses a hub that names another machine, a space or the spaces prefix', async () => {
    for (const path of ['/api/config?directory=/nodes/a1b2c3d4e5f6/x', '/api/config?directory=/spaces/a1b2c3d4e5f6/r', '/api/spaces/a1b2c3d4e5f6/config']) {
      const answer = await get(path, HUB_TOKEN);
      expect(answer.status).toBe(400);
      expect(answer.body.code).toBe('no_transit');
    }
    const header = await get('/api/config', HUB_TOKEN, { headers: { 'x-opencode-directory': '/nodes/a1b2c3d4e5f6/x' } });
    expect(header.body.code).toBe('no_transit');
  });

  it('leaves the same request from a phone to the dispatchers', async () => {
    const answer = await get('/api/config?directory=/nodes/a1b2c3d4e5f6/x', PHONE_TOKEN);
    expect(answer.status).toBe(200);
    expect(answer.remotes).toBe(true);
  });

  it('keeps a hub\'s request by session id and its status read on this machine, past both dispatchers', async () => {
    for (const path of ['/api/session/ses_1/message', '/api/openchamber/sessions/ses_1/metadata', '/api/sessions/status']) {
      const hub = await get(path, HUB_TOKEN);
      expect(hub.body).toEqual({ own: true, hub: 'hub-server-id-0001' });
      expect(hub.remotes).toBe(false);
      expect((await get(path, PHONE_TOKEN)).remotes).toBe(true);
    }
  });

  it('answers a hub from the machine\'s own state, and marks the hub that carried a prompt', async () => {
    expect((await get('/api/session', HUB_TOKEN)).body).toEqual({ own: true, hub: 'hub-server-id-0001' });
    expect((await get('/api/session', PHONE_TOKEN)).body).toEqual({ own: false, hub: null });
    expect((await get('/api/session?origin=own', PHONE_TOKEN)).body.own).toBe(true);
    expect((await get('/api/session/ses_1/prompt', HUB_TOKEN, { method: 'POST' })).body.hub).toBe('hub-server-id-0001');
  });

  it('refuses an upgrade from a known hub that names another machine', async () => {
    await get('/api/event', HUB_TOKEN);
    const written = [];
    const passed = [];
    const socket = Object.assign(new EventEmitter(), { write: (text) => { written.push(text); }, destroy: () => undefined });
    const listener = guard.guardUpgrade(() => { passed.push(true); });
    listener({ url: '/api/terminal/ws?directory=/nodes/a1b2c3d4e5f6/x', headers: { authorization: `Bearer ${HUB_TOKEN}` } }, socket, Buffer.alloc(0));
    expect(written[0]).toContain('400');
    listener({ url: '/api/terminal/ws?directory=/home/me', headers: { authorization: `Bearer ${HUB_TOKEN}` } }, socket, Buffer.alloc(0));
    expect(passed).toHaveLength(1);
  });

  it('refuses an upgrade naming another machine from a hub token it has not seen yet, and passes a phone\'s on', async () => {
    const fresh = createNoTransitGuard({ hubOfToken: async (token) => (token === HUB_TOKEN ? { hubServerId: 'hub-server-id-0001' } : null) });
    const upgrade = (token) => new Promise((resolve) => {
      const written = [];
      const socket = Object.assign(new EventEmitter(), {
        write: (text) => { written.push(text); },
        destroy: () => resolve({ refused: written.join('').includes('no_transit') }),
      });
      const req = { url: '/api/terminal/ws?directory=/nodes/a1b2c3d4e5f6/x', headers: { authorization: `Bearer ${token}` } };
      fresh.guardUpgrade((passed) => resolve({ refused: false, url: passed.url }))(req, socket, Buffer.alloc(0));
    });
    expect(await upgrade(HUB_TOKEN)).toEqual({ refused: true });
    expect(await upgrade(PHONE_TOKEN)).toEqual({ refused: false, url: '/api/terminal/ws?directory=/nodes/a1b2c3d4e5f6/x' });
  });

  it('refuses a socket opened with a URL token the machine minted for a hub, as it does a hub\'s bearer', async () => {
    const { createUiAuth } = await import('../ui-auth/ui-auth.js');
    const clients = {
      [HUB_TOKEN]: { ok: true, clientId: 'hub-record', sessionToken: 'hub-record', client: { id: 'hub-record', clientKind: 'hub' }, hubServerId: 'hub-server-id-0001' },
      [PHONE_TOKEN]: { ok: true, clientId: 'phone', sessionToken: 'phone', client: { id: 'phone', clientKind: 'mobile' } },
    };
    for (const password of ['machine-password', null]) {
      const auth = createUiAuth({ password, readSettingsFromDiskMigrated: async () => ({}), clientAuthController: { authenticateBearerToken: async (token) => clients[token] ?? null } });
      const mint = async (token) => {
        let answer = null;
        await auth.handleUrlAuthToken(
          { method: 'POST', url: '/auth/url-token', headers: { authorization: `Bearer ${token}` }, body: {}, query: {} },
          { setHeader: () => undefined, status() { return this; }, json: (value) => { answer = value; }, cookie: () => undefined, clearCookie: () => undefined },
        );
        return answer.token;
      };
      const guard = createNoTransitGuard({
        hubOfToken: async (token) => (clients[token]?.client.clientKind === 'hub' ? { hubServerId: clients[token].hubServerId } : null),
        hubOfUrlToken: (req) => {
          const issued = auth.urlAuthClientOf(req);
          return issued?.client?.clientKind === 'hub' ? { hubServerId: issued.hubServerId ?? null } : null;
        },
      });
      const upgrade = (token, bearer = null) => new Promise((resolve) => {
        const written = [];
        const socket = Object.assign(new EventEmitter(), { write: (text) => { written.push(text); }, destroy: () => resolve('refused') });
        const headers = { upgrade: 'websocket', connection: 'Upgrade' };
        if (bearer) headers.authorization = `Bearer ${bearer}`;
        const req = { method: 'GET', url: `/api/terminal/ws?directory=/nodes/a1b2c3d4e5f6/x&oc_url_token=${token}`, headers };
        guard.guardUpgrade(() => resolve('passed'))(req, socket, Buffer.alloc(0));
      });
      const request = (token, bearer = null) => new Promise((resolve) => {
        const url = `/api/fs/raw?directory=/nodes/a1b2c3d4e5f6/x&path=a&oc_url_token=${token}`;
        const req = { method: 'GET', url, originalUrl: url, query: { oc_url_token: token }, headers: bearer ? { authorization: `Bearer ${bearer}` } : {} };
        guard.middleware(req, { status() { return this; }, json: () => resolve('refused') }, () => resolve('passed'));
      });
      expect(await upgrade(await mint(HUB_TOKEN))).toBe('refused');
      expect(await upgrade(await mint(PHONE_TOKEN))).toBe('passed');
      expect(await upgrade(await mint(HUB_TOKEN), PHONE_TOKEN)).toBe('refused');
      expect(await upgrade(await mint(PHONE_TOKEN), HUB_TOKEN)).toBe('refused');
      expect(await request(await mint(HUB_TOKEN))).toBe('refused');
      expect(await request(await mint(HUB_TOKEN), PHONE_TOKEN)).toBe('refused');
      expect(await request(await mint(PHONE_TOKEN))).toBe('passed');
      auth.dispose?.();
    }
  });
});
