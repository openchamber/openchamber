import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib');
const load = name => import(pathToFileURL(join(root, `${name}.js`)));
const api = await load('git/credential-resolver');
const { gitlabDescriptor } = await load('gitlab/descriptor');
const base = await mkdtemp(join(tmpdir(), 'git-resolver-'));
const snapshotRoot = join(base, 'snapshots');
const instance = 'https://gitlab.com';
const ref = { provider: 'gitlab', instance, credentialId: 'fixture', credentialRevision: 3 };
const providerUserId = `${instance}#3`;
const credentialId = api.createHttpsCredentialReference({ ...ref, providerUserId });
const endpoint = api.normalizeGitRemoteEndpoint(`${instance}/test/project.git`);
const observed = [];
try {
  const privateKeyPath = join(base, 'fixture');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', privateKeyPath]);
  const fingerprint = execFileSync('ssh-keygen', ['-lf', `${privateKeyPath}.pub`], { encoding: 'utf8' }).split(' ')[1];
  const record = { id: 'key', privateKeyPath, fingerprint };
  let revision = 3;
  const resolver = api.createGitCredentialResolver({
    snapshotRoot, describeProvider: () => gitlabDescriptor,
    async lookupManagedSshKey(id) { assert.equal(id, record.id); return record; },
    async readTransportCredential(input) {
      assert.deepEqual(input, ref);
      return { ...input, status: 'valid', credentialRevision: revision, providerUserId, secret: 'fixture', user: { login: 'test' } };
    },
  });
  const options = { mode: 'managed', endpoint, operationId: 'test', credentialId };
  const result = await resolver.resolve(options);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.actor));
  assert.equal(result.password, 'fixture');
  observed.push(result.actor, result.username, await resolver.resolve({ mode: 'system' }),
    await resolver.resolve({ mode: 'anonymous', endpoint }));
  revision++;
  await assert.rejects(resolver.resolve(options), /provider account is unavailable/);
  await assert.rejects(resolver.resolve({ ...options, mode: 'anonymous' }), /credential-free/);
  const children = new Set();
  const controls = {
    attachChild(child) { assert.equal(this, controls); children.add(child); },
    detachChild(child) { assert.equal(this, controls); assert.ok(children.delete(child)); observed.push('detached'); },
  };
  const ssh = await resolver.resolve({ ...options, controls, credentialId: api.createSshCredentialReference('key'),
    endpoint: api.normalizeGitRemoteEndpoint('git@gitlab.com:test/project.git') });
  assert.equal(children.size, 0);
  assert.equal(ssh.key.fingerprint, fingerprint);
  assert.equal(await ssh.key.cleanup(), true);
  observed.push(await api.inspectManagedSshCredential(record, { snapshotRoot }));
  observed.push(await api.inspectManagedSshCredential({ ...record, fingerprint: `SHA256:${'A'.repeat(43)}` }, { snapshotRoot }));
  const link = join(base, 'link');
  await symlink(privateKeyPath, link);
  await assert.rejects(api.snapshotSshPrivateKey({ snapshotRoot, operationId: 'test', privateKeyPath: link, rejectSymlinkPath: true }),
    { code: 'SSH_KEY_CHANGED' });
  assert.deepEqual(await readdir(snapshotRoot), []);
  console.log(JSON.stringify(observed));
} finally {
  await rm(base, { force: true, recursive: true });
}
