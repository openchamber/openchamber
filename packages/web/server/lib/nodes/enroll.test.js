import http from 'node:http';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import { createNodeEnrollment } from './enroll.js';

const relayCandidate = { type: 'relay', relayUrl: 'wss://relay.example/ws', serverId: 'srv', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' }, priority: 30 };
const status = (serverId) => ({ v: 1, serverId, name: 'island', version: '9.9.9', platform: 'linux', capabilities: ['node.hub.v1'] });
const hubClient = { client: { id: 'c1', clientKind: 'hub' } };

const answerAs = (serverId, path, candidates) => {
  if (path === '/health') return { serverId };
  if (path === '/api/client-auth/pairing/redeem') return { ...hubClient, clientToken: 'oc_client_hub' };
  if (path === '/api/client-auth/clients') return { ...hubClient, token: 'oc_client_hub' };
  if (path === '/api/openchamber/node/status') return status(serverId);
  return { candidates };
};

const opened = [];
afterEach(async () => {
  for (const close of opened.splice(0)) await close();
});

const startMachine = async (serverId, candidates = []) => {
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => res.writeHead(req.url === '/api/client-auth/clients' ? 201 : 200).end(JSON.stringify(answerAs(serverId, req.url, candidates))));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  opened.push(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  }));
  return `http://127.0.0.1:${server.address().port}`;
};

const fakeRelay = (allowed) => {
  const requests = [];
  return {
    requests,
    allows: () => allowed,
    connection: () => ({
      host: 'relay.example',
      close: () => undefined,
      request: async ({ path }) => {
        requests.push(path);
        return { status: 200, headers: {}, body: Readable.from([Buffer.from(JSON.stringify(answerAs('srv', path, [])))]) };
      },
    }),
    wake: () => undefined,
    retire: () => undefined,
    close: () => undefined,
  };
};

const enrollment = (relay) => createNodeEnrollment({
  hubIdentity: async () => ({ serverId: 'hub-server', label: 'hub', version: '9.9.9' }),
  context: { controlDirectory: null, relay },
  installSpec: () => '@openchamber/web',
});

const linkWith = (candidates) => `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify({ v: 2, pairingId: 'p1', secret: 's1', candidates })).toString('base64url')}`;

describe('enrollment', () => {
  it('redeems once at a working address while an earlier direct address is still silent', async () => {
    const silent = http.createServer(() => undefined);
    await new Promise((resolve) => silent.listen(0, '127.0.0.1', resolve));
    try {
      const good = await startTarget('srv');
      const link = linkWith([{ type: 'lan', url: `http://127.0.0.1:${silent.address().port}`, priority: 1 }, { type: 'lan', url: good.url, priority: 2 }]);
      const result = await enrollment(fakeRelay(false)).enroll({ method: 'pairing', link });
      expect(result.route.url).toBe(good.url);
      expect(good.seen.map(({ path }) => path)).toEqual(['/health', '/api/client-auth/pairing/redeem', '/api/openchamber/node/status']);
      result.connection.close();
    } finally {
      silent.closeAllConnections();
      await new Promise((resolve) => silent.close(resolve));
    }
  });
  it('skips a direct address that answers for another server and enrolls through the relay', async () => {
    const url = await startMachine('someone-else');
    const relay = fakeRelay(true);
    const { enrollment: enrolled } = await enrollment(relay).enroll({ method: 'pairing', link: linkWith([{ type: 'lan', url, priority: 10 }, relayCandidate]) });
    expect(enrolled.serverId).toBe('srv');
    expect(enrolled.routes.map((route) => route.kind)).toEqual(['relay']);
  });

  it('reports the mismatch when no route answers for the link\'s server', async () => {
    const url = await startMachine('someone-else');
    await expect(enrollment(fakeRelay(false)).enroll({ method: 'pairing', link: linkWith([{ type: 'lan', url, priority: 10 }, relayCandidate]) }))
      .rejects.toMatchObject({ code: 'server_mismatch' });
    await expect(enrollment(fakeRelay(false)).enroll({ method: 'pairing', link: linkWith([relayCandidate]) }))
      .rejects.toMatchObject({ code: 'relay_not_allowed' });
  });

  it('returns the verified address without waiting for relay discovery', async () => {
    const url = await startMachine('srv', [relayCandidate]);
    const allowed = fakeRelay(true);
    const result = await enrollment(allowed).enroll({ method: 'password', url, password: null });
    expect(result).toMatchObject({ route: { kind: 'direct', url }, status: { serverId: 'srv' } });
    expect(allowed.requests).toEqual([]);
  });

  const startTarget = (serverId, { knowsHubs = true, exchangeRefusal = null } = {}) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        seen.push({ path: req.url, authorization: req.headers.authorization ?? null, access: req.headers['cf-access-client-id'] ?? null });
        if (req.url === '/api/client-auth/clients/hub-exchange') {
          if (!knowsHubs) return res.writeHead(404).end('Not Found');
          if (req.headers.authorization !== 'Bearer oc_client_device') return res.writeHead(401).end('{}');
          if (exchangeRefusal) return res.writeHead(403).end(JSON.stringify({ code: exchangeRefusal }));
          return res.writeHead(201).end(JSON.stringify({ ...hubClient, token: 'oc_client_hub' }));
        }
        return res.writeHead(200).end(JSON.stringify(answerAs(serverId, req.url, [])));
      });
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
      opened.push(() => new Promise((done) => { server.closeAllConnections(); server.close(done); }));
      resolve({ url: `http://127.0.0.1:${server.address().port}`, seen });
    }));
  };

  it('links a saved window by exchanging its device token, with the window\'s request headers', async () => {
    const target = await startTarget('srv-window');
    const enrolled = await enrollment(fakeRelay(false)).link({
      name: 'Studio',
      serverId: '',
      windows: [{ window: { hostId: 'host-1', url: `${target.url}/`, apiUrl: `${target.url}/` }, secrets: { clientToken: 'oc_client_device', requestHeaders: { 'CF-Access-Client-Id': 'access' } } }],
    });
    expect(enrolled.enrollment).toMatchObject({ serverId: 'srv-window', token: 'oc_client_hub', routes: [{ kind: 'direct', url: target.url, headers: { 'CF-Access-Client-Id': 'access' } }] });
    expect(target.seen.find((entry) => entry.path === '/api/client-auth/clients/hub-exchange')).toEqual({ path: '/api/client-auth/clients/hub-exchange', authorization: 'Bearer oc_client_device', access: 'access' });
  });

  it('reports a saved window whose OpenChamber is too old to exchange as needing an update', async () => {
    const target = await startTarget('srv-old', { knowsHubs: false });
    await expect(enrollment(fakeRelay(false)).link({ name: 'Old', serverId: 'srv-old', windows: [{ window: { hostId: 'host-2', url: target.url }, secrets: { clientToken: 'oc_client_device' } }] }))
      .rejects.toMatchObject({ code: 'needs_update' });
  });

  it('reports a saved window whose account access to link the machine was revoked', async () => {
    const target = await startTarget('srv-revoked', { exchangeRefusal: 'account_access_revoked' });
    await expect(enrollment(fakeRelay(false)).link({ name: 'Studio', serverId: 'srv-revoked', windows: [{ window: { hostId: 'host-3', url: target.url }, secrets: { clientToken: 'oc_client_device' } }] }))
      .rejects.toMatchObject({ code: 'account_access_revoked' });
  });

  it('joins a saved window to the machine the hub already holds for that server, without asking for another hub login', async () => {
    const target = await startTarget('srv-held');
    const result = await enrollment(fakeRelay(false)).link({ name: 'Studio', serverId: '', windows: [{ window: { hostId: 'ssh-1', url: target.url }, secrets: { clientToken: 'oc_client_device' } }] }, (serverId) => serverId === 'srv-held');
    expect(result).toEqual({ joins: 'srv-held' });
    expect(target.seen.map((entry) => entry.path)).toEqual(['/health']);
  });
});

