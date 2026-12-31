import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const actual = name => import(pathToFileURL(require.resolve(`@openchamber/web/server/lib/${name}.js`)));
const oracle = name => import(pathToFileURL(resolve(reference, `lib/${name}.js`)));
const { deriveServerId, signRelayMessage } = await actual('relay/signing-key');
const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const signingPublicJwk = publicKey.export({ format: 'jwk' });
const serverId = deriveServerId({ crypto }, signingPublicJwk);
const identity = { serverId, signingPublicJwk, sign: text => signRelayMessage({ crypto }, privateKey, text) };
const body = { message: 'Test ✓', items: [1, null] };
const operation = crypto.randomUUID();
const move = await actual('machine-work/move-security');
const prior = await oracle('machine-work/move-security');
const digest = move.digestMoveData(body);
assert.equal(move.digestMoveData, (await actual('machine-work/signed-envelope')).digestEnvelopeBody);
assert.equal(move.MOVE_WIRE_BYTES, prior.MOVE_WIRE_BYTES);
for (const [sender, receiver] of [[move, prior], [prior, move]]) {
  const context = sender.movePurpose('stage', operation);
  const wire = sender.signMoveEnvelope(identity, 'desktop', context, body);
  assert.equal(wire.body, body);
  assert.deepEqual(receiver.verifyMoveEnvelope(wire, serverId, 'desktop', context), body);
  assert.throws(() => receiver.verifyMoveEnvelope(wire, serverId, 'desktop', sender.movePurpose('capture', operation)),
    { code: 'move_proof_invalid', status: 409 });
}
const cwd = await mkdtemp(join(tmpdir(), 'move-'));
try {
  const file = join(cwd, 'db.sqlite');
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE session_v2(id TEXT PRIMARY KEY, metadata TEXT)');
    db.prepare('INSERT INTO session_v2 VALUES (?, ?)').run('session', JSON.stringify({ openchamber: { movedFrom: { operation, digest } } }));
    for (const load of [actual, oracle]) {
      const { managedMoveDatabase, checkpointMoveImport } = await load('machine-work/move-durability');
      const launch = { binary: process.execPath, args: ['-e',
        'if(process.argv.slice(1).join("/")!=="debug/paths/db")process.exit(1);console.log(process.env.FILE)'], cwd, env: { FILE: file } };
      assert.equal(await managedMoveDatabase(launch), file);
      assert.throws(() => checkpointMoveImport(file, 'session', 'other', digest), /missing/);
      checkpointMoveImport(file, 'session', operation, digest);
    }
  } finally { db.close(); }
} finally { await rm(cwd, { force: true, recursive: true }); }
console.log('Move envelopes interoperate both ways; database path and durable SQLite WAL receipt match');
