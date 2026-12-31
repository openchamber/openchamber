import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/relay', `${name}.js`))
  : `@openchamber/web/server/lib/relay/${name}.js`);
const { WebSocketServer } = createRequire(path.resolve(process.argv[3], 'package.json'))('ws');
const { createRelayTunnelClient } = await load('tunnel-client');
const { generateEcdhKeyPair, exportPublicKeyJwk, createHostHandshake } = await load('e2ee');
const { TunnelFrameType: f, encodeTunnelFrame: frame, encodeJsonPayload: json, decodeTunnelFrame,
  decodeFrameBatch, encodeFrameBatch, decodeDeliveryAck } = await load('tunnel-codec');
const pair = await generateEcdhKeyPair();
const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await once(server, 'listening');
const client = createRelayTunnelClient({
  relayUrl: `ws://127.0.0.1:${server.address().port}/test`, serverId: 'fixture', appVersion: '1', platform: 'linux',
  hostEncPubJwk: await exportPublicKeyJwk(pair.publicKey),
});
const statuses = [];
client.subscribeStatus(next => statuses.push(next));
try {
  const [ws, request] = await once(server, 'connection');
  assert.equal(new URL(request.url, 'http://localhost').searchParams.get('role'), 'client');
  const host = createHostHandshake(pair.privateKey);
  const [hello] = await once(ws, 'message');
  const session = await host.handleText(hello.toString());
  assert.ok(session.batch && session.flowControl);
  ws.send(session.replyText);
  const result = client.fetch('/fixture');
  const read = async () => {
    const [data] = await once(ws, 'message');
    return decodeFrameBatch(await session.channel.decryptor.decrypt(new Uint8Array(data))).map(decodeTunnelFrame);
  };
  const [head] = await read();
  assert.equal(head.frameType, f.HttpRequest);
  const id = head.streamId;
  const reply = [frame(f.HttpResponse, id, json({ status: 200, headers: {} })),
    frame(f.HttpBody, id, new Uint8Array(17000)), frame(f.StreamEnd, id, new Uint8Array())];
  ws.send(await session.channel.encryptor.encrypt(encodeFrameBatch(reply)));
  const ack = read();
  assert.equal((await (await result).arrayBuffer()).byteLength, 17000);
  const delivered = (await ack).find(row => row.frameType === f.DeliveryAck);
  assert.equal(decodeDeliveryAck(delivered.payload), reply.reduce((sum, row) => sum + row.length, 0));
  const terminal = new Promise(resolve => client.subscribeStatus(status => { if (status.terminal) resolve(status); }));
  ws.send(JSON.stringify({ type: 'relay-retire', code: 4029 }));
  assert.equal((await terminal).closeCode, 4029);
  await assert.rejects(client.fetch('/'), /limit reached/);
  client.retry();
  const [second] = await once(server, 'connection');
  assert.equal(client.getStatus().state, 'reconnecting');
  second.close();
} finally {
  client.close();
  for (const ws of server.clients) ws.terminate();
  server.close();
}
assert.equal(client.getStatus().state, 'idle');
console.log(JSON.stringify(statuses));
