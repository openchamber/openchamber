import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const path = 'lib/nodes/pairing-link.js';
const fixture = createECDH('prime256v1');
const pub = fixture.generateKeys();
const encoded = fixture.getPublicKey('base64url', 'compressed');
const key = { kty: 'EC', crv: 'P-256', x: pub.toString('base64url', 1, 33), y: pub.toString('base64url', 33) };
async function exercise(file) {
  const { parsePairingLink, decompressP256PublicJwk } = await import(pathToFileURL(file));
  assert.deepEqual(decompressP256PublicJwk(encoded), key);
  assert.deepEqual(decompressP256PublicJwk(`u.${key.x}.${key.y}`), key);
  const prefix = 'openchamber://connect?';
  const compact = `${prefix}v=3&i=te%20st&s=fixture&n=Local&l=https://local.test/a&t=-1!http://desk.test&l=https://local.test/b&r=one~${encoded}`;
  const parsed = parsePairingLink(compact);
  assert.deepEqual(parsed.directUrls, ['http://desk.test', 'https://local.test']);
  assert.equal(parsed.pairingId, 'test');
  assert.equal(parsePairingLink(`${compact}&e=1`), null);
  const body = { v: 2, pairingId: 'test', secret: 'fixture', candidates: [
    { type: 'relay', serverId: 'one', hostEncPubJwk: key, relayUrl: 'wss://local.test/ws#test' },
    { type: 'relay', serverId: 'two', priority: 1 },
    { type: 'tunnel', url: 'https://local.test/app' },
  ] };
  const other = parsePairingLink(`${prefix}v=2&p=${Buffer.from(JSON.stringify(body)).toString('base64url')}`);
  assert.deepEqual(other.relayServerIds, ['two', 'one']);
  assert.equal(other.relays[0].relayUrl, 'wss://local.test/ws');
  return { parsed, other };
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${path}`)), await exercise(resolve(reference, path)));
console.log('Pairing versions 2 and 3, Node public key conversion, expiration and stable route priority match');
