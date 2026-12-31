import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const installed = path => require.resolve(`@openchamber/web/server/lib/${path}.js`);
const oracle = path => resolve(reference, 'lib', `${path}.js`);

async function sample(root) {
  const load = path => import(pathToFileURL(root(path)).href);
  const { createSlotReservations } = await load('node-self/slots');
  let time = 0;
  const { reserve, outstanding } = createSlotReservations({ now: () => time });
  const idle = new Set();
  const capacity = async () => ({ total: 1, free: 1 - outstanding(idle) });
  const first = reserve(capacity);
  const denied = reserve(capacity);
  const { bind } = await first;
  await assert.rejects(denied, { name: 'NoFreeSlotError', code: 'no_free_slot', statusCode: 409 });
  bind('session');
  assert.equal(outstanding(new Set(['session'])), 0);
  const { release } = await reserve(capacity);
  time = 59_999;
  assert.equal(outstanding(idle), 1);
  time++;
  assert.equal(outstanding(idle), 0);
  await reserve(capacity);
  release();
  assert.equal(outstanding(idle), 1);

  const { openMachineWorkflowTurn } = await load('node-self/workflow-turn-store');
  const dir = await mkdtemp(join(tmpdir(), 'machine-workflow-'));
  try {
    const turn = await openMachineWorkflowTurn(dir, 'example');
    assert.equal(turn.saved, null);
    const start = turn.update({ sessionId: 'session' });
    const invalid = turn.update({ admitted: 'yes' });
    const finish = turn.update({ answer: { value: false }, delivered: true });
    await Promise.all([start, assert.rejects(invalid), finish, turn.flush()]);
    const persisted = (await openMachineWorkflowTurn(dir, 'example')).saved;
    assert.deepEqual(persisted, turn.saved);
    const { projectsSchema } = await load('nodes/project-report');
    const report = projectsSchema.parse({
      projects: [], sidebar: {}, chatsRoots: ['a', 'a', 'x'.repeat(1025), 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'],
    });
    const { openSealedEvent } = await load('workflows/webhooks/envelope');
    const { sealToHost } = await load('relay/sealed-box');
    const keys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const header = Buffer.from(JSON.stringify({ v: 1, receivedAt: 123, headers: { lang: 'français' } }));
    const size = Buffer.alloc(4);
    size.writeUInt32BE(header.length);
    const plaintext = Buffer.concat([size, header, Buffer.of(0, 255, 195)]);
    const blob = await sealToHost(plaintext, keys.publicKey, 'openchamber-hook-v1', 'event');
    const event = await openSealedEvent(blob, 'event', keys.privateKey);
    return { persisted, report, event };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(await sample(installed), await sample(oracle));
console.log('Concurrent reservations, recovery after failed writes, project reports and binary webhook bodies match');
