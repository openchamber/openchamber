import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/source-control/${name}.js`)));
const { createAccountEvents, createSourceControlProviders } = await load('provider-registry');
const events = createAccountEvents();
const out = [];
const identity = { provider: 'one', instance: 'https://one.invalid', accountId: 'offline' };
const listener = {
  async removed(payload) {
    assert.equal(this, listener);
    assert.equal(payload, identity);
    out.push('first');
    stop();
    await Promise.resolve();
    out.push('settled');
  },
};
events.subscribe(listener);
const stop = events.subscribe({ removed: () => out.push('second') });
await events.removed(identity);
await events.removed(identity);
assert.deepEqual(out, ['first', 'settled', 'second', 'first', 'settled']);
const one = { id: 'one', instance: { normalize: origin => origin } };
const failing = { id: 'two' };
const fixed = new Map([[one.id, one], [failing.id, failing]]);
const descriptors = {
  list: () => [...fixed.values()], get: id => fixed.get(id) ?? null, has: id => fixed.has(id),
  attachExtension: entry => fixed.set(entry.id, entry), detachExtension: id => fixed.delete(id),
};
const authStore = { section: id => ({
  async listInstances() {
    if (id === 'two') throw new Error('test');
    return ['http://192.168.1.1', 'http://localhost', 'https://one.invalid', 'http://192.168.1.1'];
  },
}) };
let tries = 0;
const loaders = {
  one: async () => {
    if (++tries === 1) throw new Error('retry');
    return { createProvider: services => {
      assert.equal(services.descriptor, one);
      assert.equal(services.authStore, authStore);
      assert.equal(services.configRoot, 'override');
      return { transport: { readCredential(value) { assert.equal(this.readCredential instanceof Function, true); return value; } } };
    } };
  },
  two: async () => { throw new Error('unexpected'); },
};
const registry = createSourceControlProviders({ authStore, descriptors, loaders, hostServices: { one: { configRoot: 'override' } },
  extensionServices: { handles: { revokeGuest: id => out.push(['revoke', id]) } } });
await assert.rejects(registry.implementation('one'), /retry/);
const first = registry.implementation('one');
assert.equal(first, registry.implementation('one'));
assert.equal(await first, await registry.implementation('one'));
assert.equal(tries, 2);
out.push(await registry.confirmedHttpOrigins(), await registry.implementation('missing'));
out.push(await registry.readTransportCredential({ provider: 'one', instance: 'one', credentialId: 'item', credentialRevision: 1 }));
const descriptor = { id: 'ext-test', label: 'Test', authMethods: { pat: true, cli: false }, extension: {},
  presentation: { features: {} }, capabilities: {}, settings: [] };
registry.registerExtension({ descriptor, guest: { id: 'old' } });
registry.registerExtension({ descriptor, guest: { id: 'new' } });
const ext = registry.implementation(descriptor.id);
assert.equal(ext, registry.implementation(descriptor.id));
assert.equal((await ext).descriptor, descriptor);
out.push(registry.unregisterExtension(descriptor.id), registry.unregisterExtension(descriptor.id));
assert.equal(registry.has(descriptor.id), false);
console.log(JSON.stringify(out));
