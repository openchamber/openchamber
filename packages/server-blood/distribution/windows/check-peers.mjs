import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

export async function invitePeer(request, owner) {
  const reply = await request('/api/client-auth/pairing/sessions', owner, 'POST',
    JSON.stringify({ allowedClientKinds: ['hub'] }));
  assert.equal(reply.status, 201);
  const { server, pairing } = await reply.json();
  assert.match(server.serverId, /^[A-Za-z0-9_-]{43}$/);
  const cancelled = await request(`/api/client-auth/pairing/sessions/${pairing.id}`, owner, 'DELETE');
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).cancelled, true);
  return server.serverId;
}

export async function checkPeers(request, owner, previous) {
  const clients = '/api/client-auth/clients';
  const status = '/api/openchamber/node/status';
  const call = async (path, token, expected, method = 'GET', body) => {
    const reply = await request(path, token, method, JSON.stringify(body));
    assert.equal(reply.status, expected, `${method} ${path}: ${reply.status}`);
    return reply.json();
  };
  const issue = async allowedClientKinds => {
    const { pairing } = await call('/api/client-auth/pairing/sessions', owner, 201, 'POST', { allowedClientKinds });
    return call('/api/client-auth/pairing/redeem', undefined, 200, 'POST', {
      pairingId: pairing.id, secret: pairing.secret, clientKind: 'desktop',
    });
  };
  const exchange = `${clients}/hub-exchange`;
  let grants = previous;
  if (!grants) {
    const body = { hubServerId: randomBytes(32).toString('base64url') };
    const plain = await issue(['desktop']);
    await call(exchange, plain.clientToken, 403, 'POST', body);
    const desktop = await issue(['desktop', 'hub']);
    const hub = await call(exchange, desktop.clientToken, 201, 'POST', body);
    await call(exchange, desktop.clientToken, 403, 'POST', body);
    grants = { desktop, hub };
  }
  const { desktop, hub } = grants;
  const visible = await call(clients, hub.token, 200);
  assert.deepEqual(visible.clients.map(row => row.id), [hub.client.id]);
  await call(`${clients}/${desktop.client.id}`, hub.token, 403, 'DELETE');
  await call(status, hub.token, 200);
  await call('/api/openchamber/nodes', hub.token, 403);
  if (previous) {
    await call(`${clients}/${desktop.client.id}`, owner, 200, 'DELETE');
    await call(status, hub.token, 401);
  }
  return grants;
}
