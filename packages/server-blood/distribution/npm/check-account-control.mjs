import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/relay', `${name}.js`))
  : `@openchamber/web/server/lib/relay/${name}.js`);
const { WebSocketServer } = createRequire(path.resolve(process.argv[3], 'package.json'))('ws');
const { startRelayHost, describeRelayError } = await load('host-client');
const { createRelayTunnelClient } = await load('tunnel-client');
const { generateEcdhKeyPair, exportPublicKeyJwk } = await load('e2ee');
const pair = await generateEcdhKeyPair();
const relay = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await once(relay, 'listening');
const relayUrl = `ws://127.0.0.1:${relay.address().port}/test`;
const local = createServer((req, res) => res.end('local answer'));
local.listen(0, '127.0.0.1');
await once(local, 'listening');
const calls = [];
const identity = {
  serverId: 'fixture', hostEncPrivateKey: pair.privateKey,
  signRelayAuth(role, id) { calls.push([role, id]); return { ts: 1, sig: 'fixture', pk: 'public' }; },
};
const logger = { warn: error => calls.push(error) };
const host = startRelayHost({ relayUrl, identity, localPort: local.address().port, logger,
  onShareState: id => calls.push(id), onHookEvent: () => calls.push('hook') });
let client;
try {
  const [control] = await once(relay, 'connection');
  control.send(JSON.stringify({ type: 'share-state', shareId: 'share' }));
  control.send(JSON.stringify({ type: 'hook-event' }));
  control.send(JSON.stringify({ type: 'sync', connectionIds: ['one', '', 'one', null] }));
  const [data] = await once(relay, 'connection');
  const remote = Promise.withResolvers();
  data.on('message', async (bytes, binary) => (await remote.promise).send(bytes, { binary }));
  client = createRelayTunnelClient({ relayUrl, serverId: 'fixture', appVersion: '1', platform: 'linux',
    hostEncPubJwk: await exportPublicKeyJwk(pair.publicKey) });
  const [peer] = await once(relay, 'connection');
  remote.resolve(peer);
  peer.on('message', (bytes, binary) => data.send(bytes, { binary }));
  assert.equal(await (await client.fetch('/api/test')).text(), 'local answer');
  assert.equal(host.getStatus().connectedClients, 1);
  assert.deepEqual(calls, [['host-control', null], 'share', 'hook', ['host-data', 'one']]);
  const closed = once(data, 'close');
  control.send(JSON.stringify({ type: 'sync', connectionIds: [] }));
  await closed;
  assert.equal(host.getStatus().connectedClients, 0);
  assert.equal(describeRelayError(new Error('offline')), 'offline');
} finally {
  client?.close();
  host.stop();
  for (const ws of relay.clients) ws.terminate();
  relay.close();
  local.close();
  local.closeAllConnections();
}
console.log(JSON.stringify({ calls, status: host.getStatus() }));
