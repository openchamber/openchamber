import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const { createSshKeysAdapter } = await load('account-sync/adapters/ssh-keys');
const { createManagedSshCredentialStore } = await load('git/ssh-credential-storage');
const { logicalKey } = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/vendor/account-core/index.js'))
  : '@openchamber/web/server/vendor/account-core/index.js');
const { jsonItem } = await load('account-sync/adapters/support');
const dataDir = await mkdtemp(path.join(tmpdir(), 'sync-ssh-'));
try {
  const file = path.join(dataDir, 'fixture');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'sync-test', '-f', file]);
  const fingerprint = execFileSync('ssh-keygen', ['-lf', `${file}.pub`], { encoding: 'utf8' }).split(' ')[1];
  const store = createManagedSshCredentialStore({ filePath: path.join(dataDir, 'git-ssh-credentials.json') });
  const adapter = createSshKeysAdapter({ home: dataDir, dataDir, store });
  const key = logicalKey(fingerprint);
  const value = { id: 'check', privateKey: await readFile(file, 'base64'), passphrase: null };
  const put = { type: 'put', scope: 'ssh-keys', key, expectedRevision: null, item: jsonItem(value) };
  const statuses = [];
  async function apply(op) {
    const [row] = await adapter.apply([op]);
    statuses.push(row.result);
    return row;
  }
  await apply({ ...put, key: 'invalid' });
  await apply({ ...put, key: logicalKey(`SHA256:${'A'.repeat(43)}`) });
  assert.deepEqual(await readdir(path.join(dataDir, '.ssh')), []);
  const result = await apply(put);
  assert.equal(result.result, 'applied');
  const stored = await store.lookup('check');
  assert.equal((await stat(stored.privateKeyPath)).mode & 0o777, 0o600);
  const { item, revision } = await adapter.read(key);
  assert.ok(Buffer.from(item.body).equals(put.item.body));
  assert.equal(revision, result.revision);
  await apply(put);
  await apply({ ...put, expectedRevision: revision, item: jsonItem({ ...value, id: 'another' }) });
  await apply({ ...put, type: 'delete', expectedRevision: revision });
  assert.deepEqual(statuses, ['rejected', 'deferred', 'applied', 'changed', 'deferred', 'applied']);
  assert.deepEqual((await adapter.list()).items, []);
  console.log(JSON.stringify(statuses));
} finally {
  await rm(dataDir, { recursive: true, force: true });
}
