import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/remote-credential.js')));
const instance = 'https://example.invalid';
const url = `${instance}/project.git`;
const account = { provider: 'gitlab', instance, accountId: 'fixture' };
const fallback = { id: 'fallback', transport: 'system' };
const managed = { id: 'remote', account, transport: 'account' };
const profiles = [fallback, managed];
assert.equal(api.proposeRemoteIdentity(profiles, url, fallback.id), managed);
assert.equal(api.proposeRemoteIdentity(profiles, 'https://other.invalid/project', fallback.id), fallback);
assert.equal(api.proposeRemoteIdentity(profiles, 'git@example.invalid:project', null), null);
let calls = 0;
const accounts = {
  async readAccount(input) {
    assert.equal(this, accounts);
    assert.equal(input.accountId, account.accountId);
    return { credentialId: 'fixture', credentialRevision: 3, providerUserId: `${instance}#3` };
  },
  credentialResolver: {
    async resolve({ endpoint, operationId, deadline }) {
      assert.equal(this, accounts.credentialResolver);
      assert.ok(operationId && deadline > Date.now());
      calls++;
      return { mode: 'managed', transport: 'https', allowedEndpoint: endpoint, username: 'test', password: 'synthetic' };
    },
  },
};
const lease = await api.leaseAccountHttpsCredential(url, account, accounts, 5000);
try {
  assert.equal(lease.env.GIT_ALLOW_PROTOCOL, 'https');
  assert.ok(lease.secrets.includes('synthetic'));
  assert.ok(!JSON.stringify([lease.env, lease.args]).includes('synthetic'));
  console.log(JSON.stringify({ calls, args: lease.args.length, keys: Object.keys(lease.env).sort() }));
} finally { await lease.release(); }
accounts.readAccount = async () => ({ credentialId: 'another' });
assert.equal(await api.leaseAccountHttpsCredential(url, account, accounts, 5000), null);
assert.equal(calls, 1);
