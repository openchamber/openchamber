import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/network-operation-registry.js')));
const make = api.createNetworkOperationRegistry;
const trace = [];
const plans = (operationId, operation = 'fetch') => ({
  publicPlan: { operationId, target: { operation }, transport: { mode: 'system' } },
  internalPlan: { operationId, target: { operation }, privateValue: 'internal' },
});
let time = 0;
const registry = make({ now: () => time, terminalRetentionMs: 3, plannedRetentionMs: 5, maxEntries: 2 });
const input = plans('push', 'push');
const registered = registry.register(input);
assert.ok(Object.isFrozen(registered.target));
assert.ok(!('privateValue' in registered));
input.internalPlan.target.operation = 'other';
assert.equal(registry.getInternalPlan('push').target.operation, 'push');
const events = [];
const pending = registry.start('push', async (plan, controls) => {
  assert.equal(plan, registry.getInternalPlan('push'));
  controls.markStepCompleted('validated');
  controls.markStepCompleted('validated');
  controls.updateTransportMetadata({ fingerprint: `SHA256:${'a'.repeat(43)}` });
  controls.attachChild({ kill() { events.push('killed'); } });
  controls.onCancellationRequested(() => events.push('cancelled'));
  controls.markTransferStarted();
  assert.equal(controls.hasTransferStarted('push'), true);
  registry.cancel('push');
  throw new Error('interrupted');
});
assert.equal(registry.start('push', () => assert.fail()), pending);
trace.push(await pending);
assert.deepEqual(events, ['cancelled', 'killed']);
assert.equal(trace[0].state, 'outcome-unknown');
registry.register(plans('sync', 'sync'));
trace.push(registry.cancel('sync'));
assert.equal(trace[1].stepResults.length, 3);
registry.register(plans('later'));
time = 10;
assert.equal(registry.cleanup(), 1);
assert.equal(registry.get('push').state, 'outcome-unknown');
registry.register(plans('done'));
assert.throws(() => registry.finish('done', { state: 'succeeded', hydration: { status: 'failed', submodules: [], lfs: [] } }),
  { code: 'INVALID_GIT_NETWORK_OPERATION_COMPLETION' });
trace.push(await registry.start('done', () => ({ state: 'succeeded', hydration: {
  status: 'succeeded', submodules: [{ path: 'a', status: 'succeeded' }], lfs: [],
} })));
assert.equal(trace[2].state, 'succeeded');
const durable = make({ store: {
  async recover() { return [trace[2]]; }, async read() { return null; }, async claim() {},
  async update(id, data) {
    trace.push([id, data.snapshot.state, data.remotePublicationStarted, data.localIntegrationStarted]);
    if (data.localIntegrationStarted) throw new Error('write failed');
    return data.snapshot;
  },
} });
await durable.register(plans('durable', 'sync'));
assert.equal(durable.getInternalPlan('done'), undefined);
const failed = await durable.start('durable', async (_, controls) => { await controls.markIntegrationStarted(); });
assert.equal(failed.state, 'outcome-unknown');
assert.equal(failed.stepResults[1].status, 'cancelled');
trace.push(failed);
assert.equal(api.FAILURE_ERROR_CODES, api.STATE_ERROR_CODES.failed);
assert.equal(api.expectedHydrationStatus([{ status: 'failed' }, { status: 'invalid' }]), 'invalid');
console.log(JSON.stringify(trace));
