import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const installed = name => require.resolve(`@openchamber/web/server/lib/${name}.js`);
const load = path => import(pathToFileURL(path));
const deps = {
  readSessionStates: () => ({ a: { status: 'busy' }, b: { status: 'retry' } }),
  readSessionParent: async id => id === 'a' ? null : 'a',
  readServerId: async () => 'machine', readName: () => 'desk', version: 'test', platform: 'linux',
  readModels: async confirm => confirm ? ['model'] : [],
};
async function exercise(file) {
  const api = await load(file('node-self/status'));
  const { createMachineAgentPort } = await load(file('nodes/workflow-agents'));
  const resources = { cpuLoad: 0.1, memoryAvailable: 4e9, diskFree: 1e10 };
  const reader = api.createNodeStatusReader({ ...deps, nodeAgentSlots: 0,
    readSlotSetting: () => assert.fail('legacy slot setting read by resource reader'),
    readResources: async confirm => confirm && resources });
  const pending = await reader.trackStart();
  assert.deepEqual(await reader.readLoad(), { running: 1, load: 2 });
  pending.bind('a');
  const status = await reader.read(true);
  assert.equal(status.capabilities.length, 15);
  assert.equal(status.resources, resources);
  assert.equal(status.slots.busy, 1);
  const trace = [];
  let capabilities = [...status.capabilities];
  const port = createMachineAgentPort({
    host: { isBlocked: () => false },
    delegation: {
      resolveNodeForAgents: async id => ({ id, name: 'desk' }),
      callJson: async (id, req) => { trace.push([id, req.body.action]); return true; },
    },
    askStatus: async (id, ms) => { trace.push([id, ms]); return { capabilities }; },
    drain() {},
  });
  await assert.rejects(port.candidates({ target: { kind: 'auto' } }), /not available to agents/);
  await port.requireCoordinator('node');
  for (const action of ['workflow-agent.start', 'workflow-agent.follow-up']) {
    const request = { action, input: { runId: 'pool_run', coordinator: true } };
    capabilities = [api.NODE_SQUAD_CAPABILITY, api.NODE_SQUAD_PEERS];
    await port.call('node', request);
    assert.equal(trace.at(-1)[1], api.NODE_SQUAD_PEERS);
    capabilities = [api.NODE_SQUAD_CAPABILITY, api.NODE_SQUAD_COORDINATOR_WAIT];
    await assert.rejects(port.call('node', request), { code: 'squad_update_required' });
    request.input.coordinator = false;
    await port.call('node', request);
    assert.equal(trace.at(-1)[1], api.NODE_SQUAD_CAPABILITY);
    capabilities = [api.NODE_SQUAD_PEERS];
    await assert.rejects(port.call('node', request), { code: 'squad_update_required' });
  }
  return { trace, status };
}
const old = await load(installed('node-self/status'));
assert.equal(old.NODE_CAPABILITIES.length, 12);
assert(Object.isFrozen(old.NODE_CAPABILITIES));
const legacy = await old.createNodeStatusReader({ ...deps, readSlotSetting: async () => 2 }).read();
assert.notEqual(legacy.capabilities, old.NODE_CAPABILITIES);
assert.deepEqual(legacy.capabilities, old.NODE_CAPABILITIES);
assert(!legacy.capabilities.includes(old.NODE_SQUAD_PEERS));
assert.deepEqual(await exercise(installed), await exercise(name => resolve(reference, `lib/${name}.js`)));
console.log('Legacy 12 and current 15 capabilities, coordinator v3 and worker v1 admission match');
