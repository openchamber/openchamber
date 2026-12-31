import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(process.argv[2], 'build/server/lib/git');
const home = await mkdtemp(join(tmpdir(), 'git-identity-'));
process.env.HOME = home;
process.env.OPENCHAMBER_DATA_DIR = join(home, 'new');
try {
  const api = await import(pathToFileURL(join(root, 'identity-storage.js')));
  const index = await import(pathToFileURL(join(root, 'index.js')));
  const legacy = join(home, '.config', 'openchamber');
  await mkdir(legacy, { recursive: true });
  const old = { id: 'legacy', userName: 'U', userEmail: 'u@example.invalid', sshKey: 'local-only' };
  await writeFile(join(legacy, 'git-identities.json'), JSON.stringify({ profiles: [old] }));
  const store = api.getGitIdentityStore();
  assert.equal(store, index.getGitIdentityStore());
  assert.equal(api.parsePublicGitIdentityProfile, index.parsePublicGitIdentityProfile);
  const events = [];
  const stop = store.subscribeChanges(hint => events.push(hint));
  assert.deepEqual(index.getProfile(old.id), old);
  const next = api.toPublicGitIdentityProfile(old);
  assert.equal('sshKey' in next, false);
  const marker = {};
  assert.equal(store.importProfile(old.id, current => {
    assert.deepEqual(current, old);
    return { result: marker, next };
  }), marker);
  assert.equal(store.getProfile(old.id).sshKey, old.sshKey);
  const profile = { id: 'p', userName: ' Test ', userEmail: 'test@example.invalid', name: ' Profile ', transport: 'account',
    account: { provider: 'ext-local', instance: ' host ', accountId: ' local ' } };
  assert.throws(() => api.parsePublicGitIdentityProfile(old), TypeError);
  assert.throws(() => api.parsePublicGitIdentityProfile({ ...profile, transport: 'ssh' }), /managed key/);
  const created = index.createProfile(profile);
  assert.equal(created.account.accountId, ' local ');
  assert.throws(() => index.createProfile(profile), /already exists/);
  index.updateProfile('p', { ...profile, color: ' sky ' });
  assert.equal(store.getProfile('p').color, 'sky');
  const path = join(process.env.OPENCHAMBER_DATA_DIR, 'git-identities.json');
  await chmod(path, 0o644);
  assert.equal(store.getProfiles().length, 2);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  stop();
  assert.equal(index.deleteProfile('p'), true);
  assert.throws(() => store.saveProfiles({ profiles: [old, old] }), { code: 'GIT_IDENTITY_STORE_INVALID' });
  console.log(JSON.stringify({ events, next, created, profiles: store.getProfiles() }));
} finally {
  await rm(home, { recursive: true, force: true });
}
