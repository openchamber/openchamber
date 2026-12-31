import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const { buildExtensionDescriptor } = await import(pathToFileURL(resolve(process.argv[2], 'lib/source-control/extension-descriptor.js')));
const contribution = {
  wire: 1, label: 'Fixture', repositoryPath: 'namespace/name',
  instances: { defaultInstances: ['https://forge.invalid'], custom: false, allowPort: false, allowLoopbackHttp: false },
  presentation: { urls: { changeRequest: ['/{namespace+}/{repo}/+/req/{number}'], issue: ['/{owner}/{repo}/issues/{number}'] },
    features: { issueEdit: true, submitRequirements: true }, changeRequestTemplates: ['standard'] },
  token: { header: 'Authorization', scheme: 'basic', scopes: ['repo'] },
  capabilities: { issues: true, reviewThreads: { resolve: true }, reviewDrafts: { fileComments: true }, merge: { methods: ['merge'] } },
  limits: { reviewerId: 'numeric', labelsMax: 10, reviewersMax: 20 }, terminology: { changeRequest: 'Request' },
  transport: { httpsUsername: { kind: 'login' } }, referencePrefix: { issue: '#' }, trackedItems: { batchLimit: 10 },
};
const make = value => buildExtensionDescriptor({ guestId: 'fixture', guest: { name: 'Fixture', version: '1' }, contribution: value });
const out = [];
for (const custom of [true, false]) {
  const descriptor = make({ ...contribution, instances: { ...contribution.instances, custom } });
  assert(Object.isFrozen(descriptor.capabilities.reviewThreads));
  assert(Object.isFrozen(descriptor.presentation.urls.issue));
  assert.notEqual(descriptor.presentation.urls.issue, contribution.presentation.urls.issue);
  assert(descriptor.urls.thread.pattern.test('/org/sub/app/+/req/11'));
  assert(!descriptor.urls.thread.pattern.test('/org/sub/app/req/11'));
  assert(descriptor.instance.origin('https://forge.invalid') instanceof URL);
  out.push(descriptor, descriptor.urls.thread.pattern.source, descriptor.limits.reviewerId.source);
  for (const raw of ['forge.invalid', 'https://other.invalid', 'github.com', 'https://forge.invalid:9000']) {
    try { out.push(descriptor.instance.normalize(raw)); } catch (error) { out.push(error.message); }
  }
}
for (const template of ['/a/{owner}/{number}', '/a/{unknown}', '/{owner}//{repo}/{number}']) {
  assert.throws(() => make({ ...contribution, presentation: { ...contribution.presentation, urls: { issue: [template], changeRequest: [] } } }),
    error => { out.push(error.message); return true; });
}
const { createExtensionProviders, isSourceControlProviderGuest } = await import(pathToFileURL(resolve(process.argv[2], 'lib/source-control/extension-providers.js')));
const guest = { name: 'Fixture', id: 'fixture', service: { provides: ['source-control'] }, sourceControl: contribution,
  packageRoot: 'first', capabilityGrants: ['service'] };
assert(isSourceControlProviderGuest(guest));
assert(!isSourceControlProviderGuest({ ...guest, enabled: false }));
assert(!isSourceControlProviderGuest({ ...guest, capabilities: ['model'] }));
let current = [guest];
let reject = true;
let descriptor;
const providers = createExtensionProviders({
  listGuests: async () => {
    if (reject) { reject = false; throw new Error('test'); }
    return current;
  },
  register: entry => {
    if (descriptor) assert.equal(descriptor, entry.descriptor);
    descriptor = entry.descriptor;
    assert.equal(entry.guest, current[0]);
    out.push(['register', entry.descriptor.id, entry.guest.packageRoot]);
  },
  unregister: id => out.push(['unregister', id]),
  dropSection: async id => { out.push(['drop', id]); },
  emitChanged: () => out.push('changed'),
});
assert(Object.isFrozen(providers));
await assert.rejects(providers.reconcile(), /test/);
await Promise.all([providers.reconcile(), providers.reconcile()]);
current = [{ ...guest, packageRoot: 'second' }];
await providers.reconcile();
current = [];
await providers.deactivated({ guestId: guest.id, removed: true });
assert.deepEqual(out.at(-1), ['drop', 'ext-fixture']);
console.log(JSON.stringify(out));
