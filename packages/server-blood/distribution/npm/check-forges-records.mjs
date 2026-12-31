import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const { createBindingStore } = await load('source-control/binding-storage');
const { createHttpsCredentialReference } = await load('git/credential-resolver');
const root = await mkdtemp(join(tmpdir(), 'binding-records-'));
const filePath = join(root, 'bindings.json');
try {
  const store = createBindingStore({ filePath });
  const account = { provider: 'gitlab', instance: 'https://gitlab.example', accountId: 'old' };
  const user = { providerUserId: `${account.instance}#45`, credentialRevision: 1 };
  const credentialId = createHttpsCredentialReference({ ...account, ...user, credentialId: account.accountId });
  const endpoint = { displayUrl: 'https://gitlab.example/group/app', fingerprint: 'abc' };
  const draft = { state: 'bound', configRevision: 'cfg',
    providers: [{ ...account, endpoint, primaryRemote: 'origin', readiness: 'ready' }],
    remotes: [{ name: 'origin', fetch: endpoint, push: endpoint, readiness: 'ready', mode: 'managed', credentialId }],
    auxiliary: [{ kind: 'lfs', endpoint, mode: 'managed', readiness: 'ready', credentialId }] };
  assert.deepEqual(await store.read('r'), { revision: 0, binding: null });
  const one = store.compareAndSwap('r', 0, draft);
  const two = store.compareAndSwap('r', 0, null);
  const saved = await one;
  await assert.rejects(two, { code: 'SOURCE_CONTROL_BINDING_CONFLICT', current: saved });
  assert.equal((await stat(filePath)).mode & 0o777, 0o600);
  const disconnected = await store.reconcileAccount(account);
  assert.equal(disconnected[0].binding.state, 'needs-attention');
  assert.deepEqual(await store.reconcileAccount(account), []);
  const adopted = await store.adoptAccount({ ...account, ...user, accountId: 'new' });
  assert.equal(adopted[0].binding.providers[0].accountId, 'new');
  assert.equal(adopted[0].binding.state, 'bound');
  assert.deepEqual(await store.compareAndSwap('r', 3, null), { revision: 4, binding: null });
  console.log(JSON.stringify({ saved, disconnected, adopted }));
} finally {
  await rm(root, { force: true, recursive: true });
}
