import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib');
const load = name => import(pathToFileURL(resolve(root, `${name}.js`)));
const {
  builtInDefaultHosts, createProviderDescriptors, sourceControlProviderDescriptors, publicProviderDescriptor,
} = await load('source-control/provider-descriptors');
const { normalizeSourceControlProviderInstance } = await load('source-control/provider-instance');
const registry = createProviderDescriptors();
const fixed = registry.list();
assert.ok(Object.isFrozen(fixed));
assert.equal(fixed, registry.list());
const results = [Array.from(builtInDefaultHosts)];
for (const [order, provider] of fixed.entries()) {
  const { id } = provider;
  assert.equal(provider, (await load(`${id}/descriptor`))[`${id}Descriptor`]);
  assert.equal(provider, sourceControlProviderDescriptors.get(id));
  assert.ok(Object.isFrozen(provider.capabilities));
  const published = publicProviderDescriptor(provider, order);
  assert.notEqual(published.instances.defaultInstances, provider.instance.defaultInstances);
  const normalized = normalizeSourceControlProviderInstance(id, ' HTTPS://Example.Org:443/ ');
  assert.equal(provider.instance.origin(normalized).hostname, 'example.org');
  results.push(provider, published, normalized);
}
assert.equal(registry.get('forgejo').instance.origin, registry.get('gitea').instance.origin);
assert.equal(registry.get('forgejo').capabilities, registry.get('gitea').capabilities);
assert.equal(registry.get('github').identity.noReplyEmail({ login: 'test', id: 21 }), '21+test@users.noreply.github.com');
assert.equal(registry.get('gerrit').projectPathOfRemote({ protocol: 'https', path: '/a/repo.git' }), 'repo');
for (const id of ['ext-z', 'ext-a']) {
  const item = { ...fixed[0], id };
  registry.attachExtension(item);
  assert.equal(registry.get(id), item);
  assert.equal(registry.has(id), true);
}
assert.notEqual(fixed, registry.list());
assert.deepEqual(registry.list().slice(-2).map(item => item.id), ['ext-a', 'ext-z']);
assert.equal(registry.detachExtension('ext-z'), true);
assert.equal(registry.detachExtension('ext-z'), false);
assert.throws(() => registry.attachExtension({ ...fixed[0], id: 'ext-bad', capabilities: { reviewModel: 'bad' } }), /invalid review model/);
assert.throws(() => createProviderDescriptors([fixed[0], fixed[0]]), /id is invalid/);
const encoded = JSON.stringify(results, (_, value) => value instanceof RegExp ? value.toString() : value);
console.log(createHash('sha256').update(encoded).digest('hex'));
