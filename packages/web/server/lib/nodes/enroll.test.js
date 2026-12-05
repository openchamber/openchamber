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
  it('skips a direct address that answers for another server and enrolls through the relay', async () => {
    const url = await startMachine('someone-else');
    const relay = fakeRelay(true);
    const enrolled = await enrollment(relay).enroll({ method: 'pairing', link: linkWith([{ type: 'lan', url, priority: 10 }, relayCandidate]) });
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

  it('saves the relay a machine lists only when the policy allows that relay', async () => {
    const url = await startMachine('srv', [relayCandidate]);
    const allowed = fakeRelay(true);
    expect((await enrollment(allowed).enroll({ method: 'password', url, password: null })).routes.map((route) => route.kind)).toEqual(['direct', 'relay']);
    expect(allowed.requests).toEqual(['/api/openchamber/node/status']);
    const refused = fakeRelay(false);
    expect((await enrollment(refused).enroll({ method: 'password', url, password: null })).routes.map((route) => route.kind)).toEqual(['direct']);
    expect(refused.requests).toEqual([]);
  });
});
