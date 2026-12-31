import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { createGitIdentityProvisioning } = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/identity-provisioning.js')));
const profiles = [{ name: ' TEST ' }, { name: 'test (provider)' }];
const provider = { label: 'Provider', iconId: 'icon', identity: {
  noReplyEmail({ login }) {
    assert.equal(this, provider.identity);
    return `${login}@example.invalid`;
  },
} };
const store = {
  getProfiles: () => profiles,
  createProfile(item) { profiles.push(item); return item; },
  updateProfile(id, item) { profiles[profiles.findIndex(p => p.id === id)] = item; return item; },
};
const api = createGitIdentityProvisioning({
  store, now: () => 1, randomId: () => String(profiles.length),
  describeProvider: id => {
    if (id === 'broken') throw new Error('unavailable');
    return provider;
  },
});
assert.ok(Object.isFrozen(api));
const account = { provider: 'example', instance: 'https://code.example.invalid/path', accountId: 'one' };
const user = { login: ' test ', name: ' Test User ' };
const created = api.ensureAccountIdentity({ account, user });
assert.equal(created.name, 'test (code.example.invalid)');
assert.equal(created.account, account);
assert.equal(api.ensureAccountIdentity({ account }), created);
const from = { ...account, accountId: 'two' };
const changed = api.ensureAccountIdentity({ account: from, user });
assert.equal(changed.id, created.id);
assert.equal(changed.account, from);
assert.deepEqual(api.repointAccountIdentities({ from, to: { ...account, instance: 'different' } }), []);
assert.equal(api.repointAccountIdentities({ from, to: account })[0].account, account);
api.backfillAccountIdentities([{ account: { ...from, provider: 'broken' } }, { account: from, user: { ...user, email: 'two@example.invalid' } }]);
assert.equal(profiles.at(-1).name, 'test 2');
console.log(JSON.stringify(profiles));
