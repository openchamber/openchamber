import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const api = createRequire(resolve(process.argv[2], 'lib/source-control/index.js'))('./binding-contract.js');
const endpoint = { displayUrl: 'https://git.example/group/app', fingerprint: 'abc' };
const remote = { name: 'origin', mode: 'system', fetch: endpoint, push: endpoint, readiness: 'ready' };
const provider = { provider: 'gitlab', instance: 'https://git.example', accountId: 'offline', primaryRemote: 'origin',
  readiness: 'ready', endpoint };
const binding = { repositoryId: 'r', revision: 1, state: 'bound', configRevision: 'cfg', providers: [provider],
  remotes: [remote], auxiliary: [] };
const store = { version: 2, repositories: { r: { revision: 1, binding } } };
const parsed = api.parseBindingStore(store);
assert.deepEqual(parsed, store);
assert.notEqual(parsed.repositories.r.binding, binding);
assert.equal(parsed.repositories.r.binding.providers[0].endpoint, parsed.repositories.r.binding.remotes[0].fetch);
for (const displayUrl of ['https://git.example/org/project?q=test', '/tmp/app', 'git@example:repo/../a']) {
  assert.equal(api.isSafeRepositoryEndpoint({ ...endpoint, displayUrl }), false);
}
const invalid = { code: 'INVALID_SOURCE_CONTROL_BINDINGS' };
const inherited = { ...binding, remotes: [{ ...remote, inherited: true }] };
assert.throws(() => api.parseBinding(inherited), invalid);
assert.deepEqual(api.parseBindingResponse(inherited), inherited);
assert.throws(() => api.parseBindingStore({ ...store, repositories: { r: { revision: 2, binding } } }), invalid);
assert.throws(() => api.parseBinding({ ...binding, remotes: [remote, remote] }), invalid);
const ready = api.resolveBindingReadiness(binding, { remotes: [remote] });
assert.equal(ready.remotes[0], remote);
const stale = api.resolveBindingReadiness(binding, { remotes: [] });
assert.equal(stale.state, 'needs-attention');
assert.equal(stale.providers[0].readiness, 'config-changed');
assert.equal(api.bindingSummary(stale), stale.state);
console.log(JSON.stringify({ parsed, stale }));
