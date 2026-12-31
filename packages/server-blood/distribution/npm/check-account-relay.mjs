import assert from 'node:assert/strict';
import * as nodeCrypto from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/relay', `${name}.js`))
  : `@openchamber/web/server/lib/relay/${name}.js`);
const { WebSocketServer } = createRequire(path.resolve(process.argv[3], 'package.json'))('ws');
const { createRelayKeyStore } = await load('key-store');
const { createRelayIdentityRuntime } = await load('identity');
const { openHostSeal, sealToHost } = await load('sealed-box');
const { openRelayWire } = await load('relay-wire');
const dataDir = await fs.mkdtemp(path.join(tmpdir(), 'relay-consumer-'));
const summary = {};
try {
  const keys = nodeCrypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const legacy = { privateJwk: keys.privateKey.export({ format: 'jwk' }), publicJwk: keys.publicKey.export({ format: 'jwk' }) };
  const settings = { relaySigningKey: legacy, preserve: true };
  const store = createRelayKeyStore({
    fsPromises: fs, dataDir, path, readSettingsStrict: async () => ({ ...settings }),
    async removeLegacySettings(names) { for (const name of names) delete settings[name]; },
  });
  const calls = await Promise.all([store.getOrCreate('signing', assert.fail), store.getOrCreate('signing', assert.fail)]);
  assert.equal(calls[0], legacy);
  assert.deepEqual(calls[1], legacy);
  assert.deepEqual(settings, { preserve: true });
  const identity = createRelayIdentityRuntime({ crypto: nodeCrypto, relayKeyStore: store });
  const one = await identity.getRelayIdentity();
  assert.equal(await identity.getRelayIdentity(), one);
  const publicKey = await crypto.subtle.importKey('jwk', one.hostEncPubJwk, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  const message = Buffer.from('local test');
  const envelope = await sealToHost(message, publicKey, 'consumer', 'test');
  assert.deepEqual(await openHostSeal(envelope, one.hostEncPrivateKey, 'consumer', 'test'), message);
  await assert.rejects(openHostSeal(envelope, one.hostEncPrivateKey, 'consumer', 'wrong'));
  const file = path.join(dataDir, 'relay-identity.json');
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  const signed = one.signRelayAuth('local', '1');
  assert.ok(nodeCrypto.verify('sha256', Buffer.from(`${signed.ts}.${one.serverId}.local.1`),
    { key: keys.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signed.sig, 'base64url')));
  await store.reset();
  summary.generation = store.generation();
  assert.notEqual(await identity.getRelayIdentity(), one);
  await fs.writeFile(file, '{');
  await assert.rejects(store.getOrCreate('signing', assert.fail), /identity file is corrupt/);
  assert.equal(await fs.readFile(file, 'utf8'), '{');
  summary.envelopeLength = envelope.length;
} finally {
  await fs.rm(dataDir, { recursive: true, force: true });
}

const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await once(server, 'listening');
server.on('connection', socket => socket.on('message', (message, binary) => socket.send(message, { binary })));
const wire = openRelayWire(`ws://127.0.0.1:${server.address().port}`);
const done = Promise.withResolvers();
const timeout = setTimeout(() => done.reject(new Error('Wire timeout')), 5000);
const frames = [];
try {
  wire.onopen = () => {
    wire.send('Привіт');
    wire.send(Uint8Array.of(3, 5, 7));
  };
  wire.onmessage = ({ data }) => {
    frames.push(data);
    if (frames.length === 2) wire.close(1000, 'done');
  };
  wire.onclose = done.resolve;
  wire.onerror = () => done.reject(new Error('wire error'));
  summary.close = await done.promise;
  assert.deepEqual(summary.close, { code: 1000, reason: 'done' });
  assert.deepEqual(frames, ['Привіт', Uint8Array.of(3, 5, 7)]);
} finally {
  clearTimeout(timeout);
  wire.terminate();
  for (const socket of server.clients) socket.terminate();
  await new Promise(resolve => server.close(resolve));
}
console.log(JSON.stringify(summary));
