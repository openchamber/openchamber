import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/source-control/${name}.js`)));
const { createBindingService, hostOf } = await load('binding-service');
const { fingerprintRemoteUrl } = await load('url-redaction');
const instance = 'https://git.example';
const directory = '/offline';
const id = 'repo';
const endpoint = path => {
  const displayUrl = `${instance}/${path}.git`;
  return { displayUrl, fingerprint: fingerprintRemoteUrl(displayUrl) };
};
const remote = (name, path) => ({ name, fetch: endpoint(path), push: endpoint(path) });
const origin = remote('origin', 'group/app');
const fork = remote('fork', 'user/app');
const repository = { supported: true, repositoryId: id, bare: false, configRevision: 'cfg', remotes: [origin, fork] };
const privateRemote = row => ({ name: row.name, fetch: { ...row.fetch, rawUrl: row.fetch.displayUrl },
  push: { ...row.push, rawUrl: row.push.displayUrl } });
const account = { provider: 'gitlab', instance, accountId: 'offline' };
const provider = { ...account, primaryRemote: 'origin' };
const out = [hostOf('git@example.invalid:group/app'), hostOf(instance)];
let record = { revision: 0, binding: null };
let drift = false;
let reads = 0;
const store = {
  read: async () => record,
  async compareAndSwap(repositoryId, expected, binding) {
    assert.equal(expected, record.revision);
    const revision = expected + 1;
    record = { revision, binding: binding ? { ...binding, repositoryId, revision } : null };
    return record;
  },
  adoptAccount: async identity => [identity], reconcileAccount: async identity => [identity],
};
const auxiliary = { kind: 'submodule', path: 'vendor/lib', endpoint: endpoint('group/lib') };
const api = createBindingService({
  store, resolveRepository: async () => repository,
  async resolveTransportRepository() {
    const remotes = repository.remotes.map(privateRemote);
    if (drift && ++reads === 2) remotes[0].push.fingerprint = 'different';
    return { ...repository, transportRevision: 'tr', remotes };
  },
  resolveCheckoutAuxiliary: async () => auxiliary,
  readTransportAccount: async () => ({ status: 'valid', credentialId: 'offline', credentialRevision: 7,
    providerUserId: `${instance}#21`, user: { id: 21, login: 'user' }, source: 'pat', secret: 'private-test' }),
});
const base = { directory, expectedRepositoryId: id, expectedConfigRevision: 'cfg' };
const edit = { ...base, remote: 'origin', expectedFetchFingerprint: origin.fetch.fingerprint, expectedPushFingerprint: origin.push.fingerprint };
const authority = { directory, repositoryId: id, bindingRevision: 0, configRevision: 'cfg', remote: 'origin', endpointKind: 'fetch' };
await assert.rejects(api.configureTransportBinding({}), { code: 'INVALID_SOURCE_CONTROL_BINDING' });
await assert.rejects(api.removeTransportBinding({}), { code: 'INVALID_SOURCE_CONTROL_BINDING' });
out.push(await api.validateGitTransportContext(authority));
out.push(await api.mutateProvider({ directory, expectedRepositoryId: id, expectedRevision: 0, operation: 'add', provider }));
const read = { directory, repositoryId: id, bindingRevision: 1, ...provider };
out.push(await api.validateReadContext(read), await api.validateMutationContext({ ...read, idempotencyKey: 'key',
  target: { project: { owner: 'group', name: 'app' }, number: 42, head: 'work' } }));
await assert.rejects(api.validateReadContext({ ...read, accountId: 'other' }), { code: 'SOURCE_CONTROL_BINDING_CONTEXT_MISMATCH' });
await assert.rejects(api.validateMutationContext({ ...read, idempotencyKey: 'key', target: {} }), { status: 400 });
const https = { ...edit, expectedRevision: 1, transport: 'https', credentialAccount: account };
drift = true;
await assert.rejects(api.configureTransportBinding(https), { code: 'SOURCE_CONTROL_BINDING_STALE' });
drift = false;
out.push(await api.configureTransportBinding(https));
const value = await api.get(directory);
assert.equal(value.binding.remotes[1].inherited, true);
assert.equal(value.binding.remotes[0].presentation, value.binding.remotes[1].presentation);
assert.equal(value.binding.remotes[0].presentation.username, 'user');
assert.equal(record.binding.remotes.length, 1);
out.push(value);
const access = await api.validateGitTransportContext({ ...authority, bindingRevision: 2, remote: 'fork' });
assert(Object.isFrozen(access));
out.push(access);
const aux = { ...base, operation: 'configure', transport: 'anonymous', parentRemote: 'origin',
  expectedParentFingerprint: origin.fetch.fingerprint, kind: auxiliary.kind, path: auxiliary.path,
  expectedEndpointFingerprint: auxiliary.endpoint.fingerprint, expectedRevision: 2 };
await assert.rejects(api.configureAuxiliaryBinding({ ...aux, path: '../escape' }), { status: 400 });
out.push(await api.configureAuxiliaryBinding(aux));
out.push(await api.validateGitAuxiliaryContext({ directory, repositoryId: id, bindingRevision: 3, configRevision: 'cfg',
  kind: 'submodule', rawEndpoint: auxiliary.endpoint.displayUrl }));
out.push(await api.removeTransportBinding({ ...edit, expectedRevision: 3 }));
out.push(await api.set({ ...base, expectedRevision: 4, binding: { providers: [provider], state: 'bound',
  remotes: [{ name: 'origin', mode: 'anonymous' }], auxiliary: [{ kind: auxiliary.kind, endpoint: auxiliary.endpoint, mode: 'system' }] } }));
await assert.rejects(api.validateGitTransportContext({ ...authority, endpointKind: 'push', bindingRevision: 5 }), { code: 'INVALID_REQUEST' });
await assert.rejects(api.resetRepositoryBinding({ ...base, expectedRevision: 5, confirmed: false }), { status: 400 });
out.push(await api.accountConnected({ ...account, credentialRevision: 7, providerUserId: `${instance}#21` }),
  await api.accountUnavailable(account), await api.resetRepositoryBinding({ ...base, expectedRevision: 5, confirmed: true }));
record = { revision: 0, binding: null };
out.push(await api.bindClonedRepository({ directory, approvedEndpoint: origin.fetch.displayUrl, providerAccount: account, transportMode: 'anonymous' }));
assert(!JSON.stringify(out).includes('private-test'));
console.log(JSON.stringify(out));
