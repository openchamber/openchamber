import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.resolve(consumer, 'consumer.mjs'));
const current = name => import(pathToFileURL(require.resolve(`@openchamber/web/server/lib/${name}.js`)));
const upstream = name => import(pathToFileURL(path.resolve(reference, `lib/${name}.js`)));
async function exercise(load, peer) {
  const { createRelayKeyStore } = await load('relay/key-store');
  const { createRelayIdentityRuntime } = await load('relay/identity');
  const { machineFileKeyProof, openMachineFilePayload } = await load('node-self/file-seal');
  const { createMachineFileSealing, MachineFileSealError } = await peer('nodes/file-sealing');
  const { createNodeStatusReader, defaultSlotCount, NODE_CAPABILITIES } = await load('node-self/status');
  const dataDir = await fs.mkdtemp(path.join(tmpdir(), 'machine-files-'));
  try {
    const relayKeyStore = createRelayKeyStore({ fsPromises: fs, dataDir, path, readSettingsStrict: async () => ({}),
      removeLegacySettings: async () => undefined });
    const identity = await createRelayIdentityRuntime({ crypto, relayKeyStore }).getRelayIdentity();
    const proof = JSON.stringify(machineFileKeyProof(identity));
    const node = { id: 'target', name: 'Test', serverId: identity.serverId, clientId: 'original' };
    let latest = node;
    const prepare = createMachineFileSealing({
      registry: { list: async () => [node], update: async (id, apply) => {
        assert.equal(id, node.id);
        latest = apply(latest);
        return latest;
      } },
      request: async () => ({ status: 200, body: Readable.from([proof.slice(0, 5), proof.slice(5)]) }),
    });
    const seal = await prepare(node.id);
    const payload = { files: [{ name: 'текст', content: 'hello' }] };
    const { sealed } = await seal(payload, 'project-files');
    assert.deepEqual(await openMachineFilePayload(identity, sealed, 'project-files'), payload);
    await assert.rejects(openMachineFilePayload(identity, sealed, 'session-move'));
    latest = { ...latest, removal: 'pending' };
    await assert.rejects(prepare(node.id), error => error instanceof MachineFileSealError && error.code === 'node_refused');
    const states = { root: { status: 'busy' } };
    const parents = [];
    const reader = createNodeStatusReader({
      readServerId: async () => null, readName: () => 'local', platform: 'linux', version: 'test',
      readSessionStates: () => states, readSlotSetting: async () => 3,
      readSessionParent: async id => { parents.push(id); states.child = { status: 'retry' }; return id === 'root' ? null : 'root'; },
      readModels: async () => { throw new Error('offline'); },
    });
    const reservation = await reader.reserveSlot();
    assert.deepEqual(await reader.readSlots(), { total: 3, busy: 2, free: 1 });
    reservation.bind('root');
    const status = await reader.read();
    assert.deepEqual(status.slots, { total: 3, busy: 1, free: 2 });
    assert.deepEqual(parents, ['root', 'child']);
    assert(Object.isFrozen(NODE_CAPABILITIES));
    assert.notEqual(status.capabilities, NODE_CAPABILITIES);
    return { status, capacity: [1, 7, 256].map(cores => defaultSlotCount({ cores, totalMemoryBytes: 2 ** 39 })) };
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(current, upstream), await exercise(upstream, current));
console.log('Cross-runtime machine file seal, purpose, removal race, busy roots and reservations match');
