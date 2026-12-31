import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/source-control/${name}.js`)));
const { createPatAccountAuth } = await load('pat-account-auth');
const { normalizeSshUrl, parseSshUrl } = await load('ssh-url');
const out = [];
const instance = 'https://forge.invalid';
const user = { id: 8, login: 'example' };
const account = { id: 'key', credentialId: 'key', credentialRevision: 3, providerUserId: 'uid',
  status: 'valid', token: 'fixture', user, source: 'pat', scope: 'repo' };
const state = { activeAccountId: 'key', accounts: [account, { ...account, id: 'old', status: 'invalid' }],
  cliDisabled: false, cliActive: false, sshUrl: 'ssh://forge.invalid' };
const store = {
  readInstance: async () => state,
  readAccount: async (_, id, revision) => id === account.id && revision === 3 ? account : null,
  setAccount: async () => account,
  listInstances: async () => [instance],
  listAccounts: async () => state.accounts,
  setCliActive: async (_, active) => { state.cliActive = active; },
  setCliDisabled: async (_, disabled) => state.cliDisabled = disabled,
  markAccountInvalid: async (_, id, reason) => { out.push([id, reason]); account.status = 'invalid'; },
  setSshUrl: async (_, url) => { state.sshUrl = url; },
  listSshUrls: async () => ({ [instance]: state.sshUrl }),
};
let available = true;
let problem;
const descriptor = { id: 'forge', label: 'Fixture', settings: [{ type: 'username' }, { key: 'sshUrl' }],
  authMethods: { pat: true, cli: { kind: 'command' } } };
const options = { descriptor, store, normalizeSshUrl, parseSshUrl,
  events: {
    connected: async value => out.push(['connected', value]),
    invalidated: async value => out.push(['invalidated', value]),
    removed: async value => out.push(['removed', value]),
  },
  verify: async (_, token, credentials) => {
    if (token === 'cli') return user;
    assert.equal(credentials.username, 'example');
    if (problem) throw problem;
    return user;
  },
  classifyFailure: error => error.kind,
  probe: async () => ({ supported: true }),
  cli: { tokenResult: async () => available ? { token: 'cli' } : { gone: true }, listInstances: async () => [instance] },
};
const api = createPatAccountAuth(options);
const { auth } = api;
assert(Object.isFrozen(api) && Object.isFrozen(auth));
out.push(await auth.capabilities({ instance }), await auth.status({ instance }), await auth.accounts({ instance }));
const pat = await auth.resolveAccount({ instance });
assert.equal(api.tokenFor(pat), 'fixture');
assert.equal(api.tokenFor({ ...pat }), undefined);
assert.equal(api.userFor(pat), undefined);
assert(Object.isFrozen(pat));
out.push(pat, api.loginFor(pat), api.sshUrlFor(pat));
const read = await api.readCredential({ instance, credentialId: 'key', credentialRevision: 3 });
assert.equal(read.secret, 'fixture');
assert.equal(read.user, user);
assert.equal(await api.readCredential({ instance, credentialId: 'key', credentialRevision: 2 }), null);
await assert.rejects(auth.connectToken({ instance, token: 'fixture' }), error => {
  out.push(error.sourceControlResponse);
  return error.sourceControlResponse.status === 400;
});
out.push(await auth.connectToken({ instance, username: 'example', token: 'fixture' }), await auth.listConnectedAccounts());
out.push(await auth.setSshUrl({ instance, sshUrl: 'ssh://git@secondary.invalid:2222' }), await auth.listSshHosts());
out.push(await auth.activate({ instance, accountId: `${instance}#cli:8` }));
const cli = await auth.resolveAccount({ instance });
assert.equal(api.userFor(cli), user);
assert.equal(api.tokenFor(cli), 'cli');
out.push(cli, await auth.readCurrentAccountId({ instance }), await auth.listInstances());
await assert.rejects(auth.resolveAccount({ instance, accountId: `${instance}#cli:9` }), error => {
  out.push(error.sourceControlIdentity);
  return error.status === 401;
});
available = false;
out.push(await auth.status({ instance }));
assert.equal(state.cliActive, false);
problem = Object.assign(new Error('unavailable'), { kind: 'network' });
out.push(await auth.status({ instance }));
problem.kind = 'invalid-token';
out.push(await auth.status({ instance }));
assert.equal(account.status, 'invalid');
const service = createPatAccountAuth({ ...options, descriptor: { ...descriptor, authMethods: { pat: false, cli: { kind: 'service' } } },
  cli: { status: async () => user, listInstances: async () => [] } });
out.push(await service.auth.status({ instance }), await service.auth.setCliDisabled({ instance, disabled: true }));
assert.equal(await service.auth.readCurrentAccountId({ instance }), null);
console.log(JSON.stringify(out));
