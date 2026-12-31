import assert from 'node:assert/strict';
import * as nodeCrypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { constants, inflateRawSync } from 'node:zlib';

const load = name => import(process.argv[2]
  ? pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const scratch = await fs.mkdtemp(join(tmpdir(), 'account-consumer-'));
const facts = {};
try {
  const { accountKeysChannel, startServerAccountKeys, CRASH_AFTER_PUBLISH_ENV } = await load('account-keys/server');
  const messages = [];
  let subscriber;
  const close = () => messages.push('close');
  const channels = {
    subscribe(target, events) {
      assert.equal(this, channels);
      assert.deepEqual(target, { apiUrl: 'https://account.invalid', token: 'fixture' });
      subscriber = events;
      return close;
    },
  };
  const stop = accountKeysChannel(channels)({ apiUrl: 'https://account.invalid', token: 'fixture', deviceId: 'local' },
    packet => messages.push(packet));
  assert.equal(stop, close);
  subscriber.onOpen();
  subscriber.onMessage({ t: 'keys', ignored: true });
  subscriber.onMessage({ t: 'sync' });
  stop();
  assert.deepEqual(messages, [{ t: 'open' }, { t: 'keys' }, 'close']);
  const keys = startServerAccountKeys({ dataDir: scratch, channels, credentials: () => [], env: {},
    appVersion: '1', broadcast: assert.fail, forgetSyncState: assert.fail, onUnauthorized: assert.fail });
  try {
    assert.deepEqual(keys.status(), []);
    facts.keys = [CRASH_AFTER_PUBLISH_ENV, Object.keys(keys).sort(), messages];
  } finally {
    keys.stop();
  }

  const { createHttpSyncTransport } = await load('account-sync/transport');
  const { SyncTransportError } = await load('account-sync/contracts');
  const transport = createHttpSyncTransport({
    baseUrl: 'https://sync.invalid', keyspace: 'a b', token: async () => 'fixture',
    async fetchImpl(url, init) {
      assert.equal(init.headers.get('authorization'), 'Bearer fixture');
      facts.request = [String(url), init.method];
      return new Response('busy', { status: 429, headers: { 'Retry-After': '4' } });
    },
  });
  await assert.rejects(transport.snapshot('x/y', 5, 'abc'), error =>
    error instanceof SyncTransportError && error.code === 'rate_limited' && error.retryAfterMs === 4000);
  const { nodeCompression } = await load('account-sync/compression');
  const data = new TextEncoder().encode('Передача даних'.repeat(10));
  const packed = await nodeCompression.gzip(data);
  assert.deepEqual(await nodeCompression.gunzip(packed, data.length), data);
  await assert.rejects(nodeCompression.gunzip(packed, 8));
  const { createCutoverBuilder } = await load('account-sync/rotation');
  const cutovers = createCutoverBuilder({ transport: { overview: async () => ({ namespaces: [] }) }, compression: nodeCompression });
  assert.deepEqual(await cutovers({ keyring: { generation: 1, keys: new Map() } }), []);

  const { createStreamDeflater } = await load('relay/stream-deflate');
  const stream = createStreamDeflater();
  const tail = Buffer.from([0, 0, 255, 255]);
  const chunks = [await stream.flush(data), tail, await stream.flush(data), tail];
  assert.deepEqual(inflateRawSync(Buffer.concat(chunks), { finishFlush: constants.Z_SYNC_FLUSH }), Buffer.concat([data, data]));
  stream.close();
  await assert.rejects(stream.flush(data), /closed/);
  const relay = await load('relay/e2ee');
  const { createClientHandshake } = await load('relay/client-handshake');
  const pair = await relay.generateEcdhKeyPair();
  const host = relay.createHostHandshake(await relay.importEcdhPrivateKey(await crypto.subtle.exportKey('jwk', pair.privateKey)));
  const client = await createClientHandshake(await relay.exportPublicKeyJwk(pair.publicKey));
  const hello = JSON.stringify({ ...JSON.parse(client.helloText), compact: true });
  const server = await host.handleText(hello);
  assert.equal(server.type, 'established');
  assert.equal(server.compact, true);
  assert.equal((await host.handleText(hello)).text, server.replyText);
  const peer = await client.handleText(server.replyText);
  assert.equal(peer.type, 'established');
  const frame = await peer.channel.encryptor.encrypt(data);
  assert.deepEqual(await server.channel.decryptor.decrypt(frame), data);
  assert.deepEqual(await peer.channel.decryptor.decrypt(await server.channel.encryptor.encrypt(data)), data);
  facts.relay = [server.replyText, relay.RelayCloseCode, peer.batch, peer.flowControl];
  const { relayDialBypassesProxy } = await load('relay/relay-socket');
  facts.proxy = [
    ['ws://localhost', ''], ['wss://x.invalid', '*.invalid:443'], ['ws://x.invalid', '*.invalid:443'],
    ['wss://[2001:db8::1]', '[2001:db8:0:0:0:0:0:1]:443'], ['ws://192.0.2.3', '192.0.2.1-192.0.2.4'],
  ].map(args => relayDialBypassesProxy(...args));
  assert.deepEqual(facts.proxy, [true, true, false, true, true]);

  const { writeJsonAtomic, withJsonTargets } = await load('shared/atomic-json');
  const file = join(scratch, 'data.json');
  const link = join(scratch, 'alias');
  await fs.symlink('data.json', link);
  const result = {};
  const saved = await withJsonTargets(fs, [link], async () => {
    await assert.rejects(withJsonTargets(fs, [file], assert.fail), { status: 409 });
    await writeJsonAtomic(fs, link, '{}', 'follow', 0o600);
    return result;
  });
  assert.equal(saved, result);
  await assert.rejects(writeJsonAtomic(fs, link, '[]', 'follow', undefined, async () => { throw new Error('cancel'); }), /cancel/);
  assert.equal(await fs.readFile(file, 'utf8'), '{}');
  assert.deepEqual((await fs.readdir(scratch)).sort(), ['alias', 'data.json']);
  const { beforePushDeadline } = await load('notifications/push-deadline');
  assert.equal(beforePushDeadline({}, assert.fail), true);
  assert.equal(beforePushDeadline({ deadlineAt: 8 }, () => 8), true);
  const reason = new Error('clock');
  assert.throws(() => beforePushDeadline({ deadlineAt: 8 }, () => { throw reason; }), error => error === reason);
  const { shareDeadline } = await load('share-pages/expiry');
  const friday = new Date(2026, 2, 6, 16).getTime();
  facts.expiry = [shareDeadline(friday), shareDeadline(friday, 1.5)];
  const { renderOauthCallbackPage } = await load('shared/oauth-callback-page');
  facts.page = renderOauthCallbackPage({ title: '<title>', message: `&"'`, trustedHtml: '<i>ok</i>' });
  assert.match(facts.page, /&amp;&quot;&#39;/);
  const { isMachineClientKind, isDeviceClientKind } = await load('client-auth/client-policy');
  facts.kinds = ['browser', 'hub', 'mobile', 'desktop', null].map(kind => [isMachineClientKind(kind), isDeviceClientKind(kind)]);
  const connections = await load('client-auth/client-connections');
  const group = connections.createClientConnections();
  const req = {};
  const account = { accountId: 'account', accessEpoch: 5, browserDeviceId: 'device' };
  connections.rememberRequestAccount(req, account);
  const remembered = connections.requestAccountOf(req);
  assert.notEqual(remembered, account);
  assert.equal(remembered, connections.requestAccountOf(req));
  assert.equal(connections.requestAccountOf({}), null);
  const closed = [];
  const release = connections.trackRequestClientConnection(req, () => closed.push(1), group);
  assert.equal(group.closeAccount('account', 5), 0);
  assert.equal(group.closeBrowsersExcept('account', new Set(['device'])), 0);
  assert.equal(group.closeBrowsersExcept('account', new Set()), 1);
  release();
  assert.equal(group.closeAccount('account'), 0);
  connections.rememberRequestClient(req, 'client:phone');
  connections.trackRequestClientConnection(req, () => closed.push(2), group);
  assert.equal(group.closeAccount('account'), 0);
  assert.equal(group.closeClient('phone'), 1);
  assert.deepEqual(closed, [1, 2]);
  const signing = await load('relay/signing-key');
  const provider = { crypto: nodeCrypto };
  const signer = nodeCrypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const publicJwk = signer.publicKey.export({ format: 'jwk' });
  const signingKey = await signing.getOrCreateRelaySigningKeypair({ ...provider, relayKeyStore: {
    async getOrCreate(kind) {
      assert.equal(kind, 'signing');
      return { privateJwk: signer.privateKey.export({ format: 'jwk' }), publicJwk };
    },
  } });
  assert.equal(signingKey.publicJwk, publicJwk);
  const signature = signing.signRelayMessage(provider, signingKey.privateKey, 'offline');
  assert.ok(nodeCrypto.verify('SHA256', Buffer.from('offline'), { key: signer.publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature, 'base64url')));
  facts.serverId = signing.deriveServerId(provider, { crv: 'P-256', kty: 'EC', x: 'x', y: 'y' });
  const codec = await load('relay/tunnel-codec');
  const known = codec.encodeTunnelFrame(codec.TunnelFrameType.KnownChunks, 15, data);
  assert.deepEqual(codec.decodeTunnelFrame(known).payload, data);
  assert.throws(() => codec.frameStreamId(new Uint8Array(2)), codec.TunnelCodecError);
  assert.equal(codec.decodeDeliveryAck(codec.encodeDeliveryAck(Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER);
  const callbacks = [];
  const batches = [];
  const batcher = codec.createOutboundFrameBatcher({ defer: fn => callbacks.push(fn), sendBatch: frames => batches.push(frames) });
  batcher.enqueue(known);
  batcher.enqueue(codec.encodeTunnelFrame(codec.TunnelFrameType.Ping, 5, data));
  batcher.dropStream(5);
  assert.equal(callbacks.length, 1);
  callbacks.shift()();
  assert.equal(batches[0].length, 1);
  assert.equal(batches[0][0], known);
  batcher.dispose();
  const message = await load('notifications/message');
  assert.equal(message.prepareNotificationLastMessage, (await load('notifications/index')).prepareNotificationLastMessage);
  facts.notification = [
    message.genericNotificationTitle('goal_budget'), message.truncateNotificationText('a😀b', 2),
    await message.prepareNotificationLastMessage({ message: '## Heading\n```ts\nhidden\n```\n_hello_', settings: { maxLastMessageLength: 10 } }),
  ];
  assert.equal(facts.notification[1], 'a\ud83d...');
  const inputs = await load('client-auth/inputs');
  assert.equal(inputs.constantTimeEqual('ff', 'ff', nodeCrypto), true);
  assert.equal(inputs.constantTimeEqual('ff', 'ffff', { timingSafeEqual: assert.fail }), false);
  console.log(JSON.stringify(facts));
} finally {
  await fs.rm(scratch, { recursive: true, force: true });
}
