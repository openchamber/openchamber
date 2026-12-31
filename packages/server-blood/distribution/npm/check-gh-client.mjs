import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = resolve(process.argv[2], 'build/server/lib/github');
const dir = await mkdtemp(join(tmpdir(), 'gh-client-'));
const original = globalThis.fetch;
try {
  Object.assign(process.env, { HOME: dir, PATH: dir, GH_CONFIG_DIR: dir, OPENCHAMBER_DATA_DIR: dir });
  for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_HOST', 'OPENCHAMBER_GITHUB_CLIENT_ID', 'OPENCHAMBER_GITHUB_SCOPES']) delete process.env[key];
  const load = name => import(pathToFileURL(join(base, `${name}.js`)));
  const [device, hosts, gh, profiles, auth, kit] = await Promise.all(['device-flow', 'host-trust', 'gh-cli-credential', 'gh-cli-logins', 'auth', 'octokit'].map(load));
  const { Octokit } = await import(pathToFileURL(createRequire(join(base, 'octokit.js')).resolve('@octokit/rest')));
  const payload = { device_code: 'abc', user_code: 'q', verification_uri: 'https://example.test', expires_in: 30, interval: 3 };
  const start = { clientId: 'id+', scope: 'one two', fetch: async (url, init) => {
    assert.equal(url, 'https://github.com/login/device/code');
    assert.equal(init.redirect, 'error');
    assert.equal(init.body, 'client_id=id%2B&scope=one+two');
    assert.ok(init.signal instanceof AbortSignal);
    return { ok: true, json: async () => payload };
  } };
  assert.equal(await device.startDeviceFlow(start), payload);
  await assert.rejects(device.startDeviceFlow({ ...start, fetch: async () => new Response('bad') }), /Invalid GitHub device/);
  await assert.rejects(device.exchangeDeviceCode({ clientId: 'x', deviceCode: 'a', fetch: async () => ({ status: 401, ok: false, json: async () => payload }) }), e => e.status === 401 && e.payload === payload);
  const hold = setTimeout(() => {}, 5000);
  try {
    await assert.rejects(device.startDeviceFlow({ ...start, timeoutMs: 1, fetch: (_, init) => new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    }) }), { name: 'TimeoutError' });
  } finally { clearTimeout(hold); }
  const config = join(dir, 'hosts.yml');
  await writeFile(config, 'github.com:\n  user: Alice\n  users:\n    alice: {}\n    bob: {}\nCorp.Test:\n  user: Bob\nother.test:\n  user: 2\n');
  assert.deepEqual(hosts.listTrustedGitHubHosts(), ['corp.test']);
  assert.equal(hosts.isTrustedGitHubHost(' OTHER.test '), false);
  assert.equal(await hosts.isTrustedGitHubHostOrStored(' CORP.test '), true);
  assert.deepEqual(hosts.storedGhLogins('github.com'), { active: 'Alice', logins: ['Alice', 'bob'] });
  assert.deepEqual(hosts.storedGhLoginUser('corp.test'), { id: 0, login: 'Bob' });
  assert.deepEqual(await gh.readGhCliToken(), { missing: true, token: null, answered: false });
  await writeFile(join(dir, 'gh'), `#!/bin/sh
[ "$1 $2" = "auth token" ] || exit 3
printf '%s:%s\\n' "$GH_HOST" "$4" >> "$HOME/requests"
printf '%s' "\${4:-Alice}"
`, { mode: 0o700 });
  const tokens = await Promise.all([gh.getGhCliToken(), gh.getGhCliToken(' GitHub.Com ')]);
  assert.deepEqual(tokens, ['Alice', 'Alice']);
  assert.equal(await readFile(join(dir, 'requests'), 'utf8'), 'github.com:\n');
  gh.forgetGhCliToken(null, 'Alice');
  const rawUser = { id: 11, login: 'Alice', avatar_url: '', name: ' A ' };
  const opts = { createOctokit: async (token, account, host) => {
    assert.equal(host, 'github.com');
    assert.equal(account, '');
    return { rest: { users: { getAuthenticated: async () => ({ data: token === 'Alice' ? rawUser : { id: 22, login: token } }) } } };
  } };
  const entries = await profiles.readGhCliLogins(undefined, opts);
  assert.equal(entries.length, 2);
  assert.ok(Object.isFrozen(entries) && Object.isFrozen(entries[0].user));
  assert.equal(entries[0].profile, rawUser);
  assert.equal(await profiles.findGhCliLogin(null, 'github.com#cli:22', opts), entries[1]);
  assert.equal(await profiles.getGhCliLoginToken(null, entries[1]), 'bob');
  assert.equal(await readFile(join(dir, 'requests'), 'utf8'), 'github.com:\ngithub.com:\ngithub.com:bob\n');
  const failure = new Error('offline');
  await assert.rejects(profiles.findGhCliLogin(null, 'corp.test#cli:3', { createOctokit() { throw failure; } }), e => e === failure);
  const path = join(dir, 'test.json');
  const store = auth.createGitHubAuthStore({ filePath: path });
  const input = { accessToken: 'example', user: { id: 11, login: 'Alice' } };
  await writeFile(path, JSON.stringify([{ ...input, current: true }, { ...input, createdAt: 12, accessToken: 'other' }]));
  assert.equal((await store.getActiveForHost('github.com')).accessToken, 'example');
  assert.equal(JSON.parse(await readFile(path)).version, 2);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  const other = auth.createGitHubAuthStore({ filePath: path });
  const [a, b] = await Promise.all([store.setAccount(input), other.setAccount({ ...input, source: 'pat' })]);
  assert.notEqual(a.credentialId, b.credentialId);
  assert.equal((await store.listAccounts()).length, 3);
  assert.equal(await store.activateForHost(null, a.credentialId), true);
  assert.equal(await store.markInvalid(a.credentialId), true);
  assert.equal(await store.markInvalid(a.credentialId), false);
  assert.equal((await store.listAccounts()).find(row => row.id === a.credentialId).providerUserStatus, 'available');
  assert.equal(await store.readAccountAnyInstance(b.credentialId, 2), null);
  assert.equal((await store.readAccountAnyInstance(b.credentialId, 1)).source, 'pat');
  assert.equal(await store.removeAccountForHost(null, b.credentialId), true);
  assert.equal((await store.listOAuthAccounts()).length, 1);
  await store.setCliActiveForHost('corp.test', true, 'bob');
  await store.setCliActiveForHost('corp.test', true);
  assert.equal(JSON.parse(await readFile(path)).instances['corp.test'].cliLogin, 'bob');
  await store.setCliDisabledForHost('corp.test', true);
  assert.equal(await store.setCliActiveForHost('corp.test', true), false);
  for (const bad of ['{', '{"version":1}', '{"version":2,"credentials":[],"activeCredentialId":null,"other":1}']) {
    await writeFile(path, bad);
    await assert.rejects(store.listAccounts(), { code: 'INVALID_GITHUB_AUTH' });
    assert.equal(await readFile(path, 'utf8'), bad);
  }
  await auth.setGhCliActive(true, ' Alice ');
  assert.equal(await auth.getGhCliLoginForHost('github.com'), 'Alice');
  await auth.setGhCliDisabled(true);
  assert.equal(await auth.isGhCliActiveForHost('github.com'), false);
  await auth.setGhCliDisabled(false);
  const saved = await auth.setGitHubAuth(input);
  const client = kit.createOctokit('example', 'abc', 'Corp.Test');
  assert.ok(client instanceof Octokit);
  assert.equal(kit.getOctokitCacheIdentity(client), `github:${createHash('sha256').update('abc\0example').digest('base64url')}`);
  assert.equal(Object.getOwnPropertyDescriptor(client, 'openChamberHost').writable, false);
  assert.equal(client.openChamberHost, 'corp.test');
  assert.ok((await kit.getOctokitOrNull()) instanceof Octokit);
  assert.equal(await kit.getOctokitForHost('github.com'), null);
  assert.equal(kit.selectTokenForHost(null, { ghToken: 'a', storedToken: 'b', ghCliActive: false }), 'b');
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push([url, init]);
    if (init.signal.aborted) throw init.signal.reason;
    if (init.headers['if-none-match']) return new Response(null, { status: 304 });
    return Response.json(rawUser, { headers: { etag: 'etag' } });
  };
  for (let i = 0; i < 3; i++) assert.deepEqual((await client.rest.users.getAuthenticated()).data, rawUser);
  assert.equal(seen[0][0], 'https://corp.test/api/v3/user');
  assert.equal(seen[0][1].redirect, 'error');
  assert.equal(seen[1][1].headers['if-none-match'], 'etag');
  const abort = AbortSignal.abort(failure);
  const log = console.error;
  console.error = () => {};
  try {
    await assert.rejects(client.rest.users.getAuthenticated({ request: { signal: abort } }));
    assert.equal(seen.at(-1)[1].signal, abort);
  } finally { console.error = log; }
  await auth.setGhCliActive(true);
  assert.equal((await kit.getGitHubCliCredential('github.com#cli:11', 1)).user, rawUser);
  assert.equal(await kit.getGitHubCliCredential('github.com#cli:11', 2), null);
  await auth.setGhCliActive(false);
  console.log('device, hosts, CLI, local auth, Octokit, cancellation, ETag');
  {
    const calls = [];
    const resolved = await kit.getOctokitForAccountId(saved.accountId, { async onUnauthorized(...args) { calls.push(args); } });
    assert.ok(resolved.octokit instanceof Octokit);
    globalThis.fetch = async () => Response.json({ message: 'denied' }, { status: 401 });
    console.error = () => {};
    try {
      await assert.rejects(resolved.octokit.rest.users.getAuthenticated(), err => err.status === 401 && err.sourceControlInvalidated && err.sourceControlIdentity === calls[0][0]);
    } finally { console.error = log; }
    assert.deepEqual(calls, [[{ provider: 'github', instance: 'github.com', accountId: saved.accountId }, true]]);
    const callbackError = new Error('invalidation failed');
    const retry = await kit.getOctokitForAccountId(saved.accountId, { onUnauthorized() { throw callbackError; } });
    console.error = () => {};
    try {
      await assert.rejects(retry.octokit.rest.users.getAuthenticated(), err => err === callbackError);
    } finally { console.error = log; }
    const enterprise = await auth.setGitHubAuthForHost('private.test', { ...input, source: 'pat' });
    assert.equal(await hosts.isTrustedGitHubHostOrStored('private.test'), true);
    assert.equal((await auth.getGitHubAuthForHost('private.test')).accountId, enterprise.accountId);
    assert.ok(await kit.getOctokitForHost('private.test') instanceof Octokit);
    console.log('enterprise, exact account, unauthorized callback');
    const { createGitHubAccounts } = await load('accounts');
    const events = [];
    const cloud = { instance: 'github.com' };
    const corp = { instance: 'private.test' };
    let consumed = 0;
    let emails = 0;
    let state = 'ok';
    let reply = { error: 'slow_down' };
    const profile = { id: 11, login: 'Alice', name: 'Alice A', avatar_url: 'https://example.test/a' };
    const accounts = createGitHubAccounts({
      events: {
        async connected(event) { events.push(['connected', event]); },
        async removed(event) { events.push(['removed', event]); },
        async invalidated(event) { events.push(['invalidated', event]); },
      },
      createOctokit: async () => (token, id, host) => ({
        openChamberCacheIdentity: `${host}:${id}`,
        rest: { users: {
          async getAuthenticated() {
            if (state !== 'ok') throw Object.assign(new Error('refused'), { status: state });
            return { data: profile };
          },
          async listEmailsForAuthenticatedUser(params) {
            emails++;
            assert.equal(params.per_page, 100);
            if (host === 'private.test') throw Object.assign(new Error('no email'), { status: 403 });
            return { data: [{ email: 'secondary', verified: true }, { primary: true, email: 'primary', verified: true }] };
          },
        } },
      }),
      fetch: async url => Response.json(url.endsWith('/code') ? payload : reply),
    });
    assert.ok(Object.isFrozen(accounts));
    assert.equal((await accounts.capabilities(cloud)).authenticationMethods.device.available, true);
    assert.equal((await accounts.capabilities(corp)).authenticationMethods.pat.available, true);
    await assert.rejects(accounts.startDeviceFlow(corp), error => error.sourceControlResponse.status === 400);
    const { flow, result } = await accounts.startDeviceFlow(cloud);
    assert.equal(result.userCode, 'q');
    const complete = () => accounts.completeDeviceFlow({ ...cloud, ...flow }, { consume() { consumed++; } });
    assert.equal((await complete()).pending, true);
    assert.equal(consumed, 0);
    reply = { error: 'access_denied' };
    assert.equal((await complete()).pending, false);
    assert.equal(consumed, 1);
    reply = { access_token: 'fixture', scope: 'repo' };
    assert.equal((await complete()).body.connected, true);
    assert.equal(consumed, 2);
    assert.equal(events[0][1].user.email, 'primary');
    assert.equal(events[0][1].renews[0].accountId, saved.accountId);
    assert.equal((await accounts.accounts(cloud)).length, 2);
    assert.equal((await accounts.status(cloud)).connected, true);
    assert.equal((await accounts.status(corp)).connected, true);
    const before = emails;
    assert.equal((await accounts.status(corp)).connected, true);
    assert.equal(emails, before);
    assert.equal((await accounts.activate({ ...cloud, accountId: saved.accountId })).connected, true);
    assert.equal((await accounts.activate({ ...cloud, accountId: 'github.com#cli:11' })).cli.active, true);
    assert.deepEqual(await accounts.remove({ ...cloud, accountId: 'github.com#cli:11' }), { removed: true });
    assert.equal(await auth.isGhCliActiveForHost('github.com'), false);
    await assert.rejects(accounts.activate({ ...cloud, accountId: 'absent' }), error => error.sourceControlResponse.status === 404);
    assert.equal((await accounts.setCliDisabled({ ...cloud, disabled: true })).disabled, true);
    assert.equal((await accounts.connectToken({ ...corp, token: 'test' })).connected, true);
    const connected = events.at(-1)[1].account.accountId;
    state = 503;
    assert.equal((await accounts.activate({ ...corp, accountId: connected })).status, 'temporarily-unavailable');
    await assert.rejects(accounts.status(corp), { kind: 'temporarily-unavailable' });
    state = 401;
    await assert.rejects(accounts.connectToken({ ...corp, token: 'bad' }), { kind: 'invalid-token' });
    assert.equal((await accounts.status(corp)).connected, false);
    assert.equal(events.at(-1)[0], 'invalidated');
    assert.equal(events.at(-1)[1].accountId, connected);
    assert.deepEqual(await accounts.remove({ ...corp, accountId: connected }), { removed: false });
    assert.deepEqual(await accounts.remove({ ...cloud, accountId: saved.accountId }), { removed: true });
    assert.equal(events.at(-1)[0], 'removed');
    await writeFile(join(dir, 'github-auth.json'), 'invalid');
    await assert.rejects(accounts.accounts(cloud), error => error.sourceControlResponse.body.code === 'INVALID_GITHUB_AUTH');
    console.log('account actions, grants, renewals, profile cache, activation, invalidation and removal');
  }
} finally {
  globalThis.fetch = original;
  await rm(dir, { recursive: true, force: true });
}
