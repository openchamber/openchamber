import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`)));
const { createManagedSshCredentialStore: create } = await load('git/ssh-credential-storage');
const { createSshPassphraseStore } = await load('git/ssh-passphrases');
const { subscribeFilePublication } = await load('shared/file-publication');
const root = await fs.mkdtemp(join(tmpdir(), 'git-ssh-'));
try {
  const filePath = join(root, 'state');
  const trace = [];
  const unsubscribe = subscribeFilePublication(filePath, hint => trace.push(hint));
  const store = create({ filePath });
  const fingerprint = `SHA256:${'a'.repeat(43)}`;
  const record = { id: 'key', privateKeyPath: join(root, 'example'), fingerprint };
  const invalid = { code: 'INVALID_MANAGED_SSH_CREDENTIAL_STORE' };
  assert.ok(Object.isFrozen(store));
  const state = await store.append(record);
  assert.ok([state, state.keys, state.keys[0]].every(Object.isFrozen));
  await assert.rejects(store.append(record), invalid);
  await assert.rejects(store.append(record, { maxKeys: 1 }), { code: 'MANAGED_SSH_CREDENTIAL_LIMIT' });
  const marker = {};
  const update = await store.importCredential(fingerprint, async current => {
    assert.deepEqual(current, record);
    return { result: marker, next: { ...current, passphraseCredentialId: 'cred_example' } };
  });
  assert.equal(marker, update);
  const broken = create({ filePath, fsImpl: { ...fs, rename: async () => { throw new Error('disk'); } } });
  await assert.rejects(broken.importCredential(fingerprint, async () => ({ next: null, rollback: async () => trace.push('rollback') })), /disk/);
  assert.equal((await store.lookup(record.id)).passphraseCredentialId, 'cred_example');
  assert.deepEqual(trace, [{ origin: 'user' }, undefined, 'rollback']);
  unsubscribe();
  const items = [{ integrationID: 'other', id: 'other', value: { type: 'key', key: 'other' } }];
  const passphrases = createSshPassphraseStore({
    list: async () => items, create: async item => items.push(item), remove: async id => trace.push(id),
  });
  await passphrases.create('example', 'fixture');
  assert.equal(items[1].activate, false);
  assert.equal(await passphrases.read('example'), 'fixture');
  assert.equal(await passphrases.read('other'), null);
  await passphrases.remove('other');
  await passphrases.remove('example');
  assert.deepEqual(trace.slice(3), ['example']);
  console.log(JSON.stringify(trace));
} finally { await fs.rm(root, { force: true, recursive: true }); }
