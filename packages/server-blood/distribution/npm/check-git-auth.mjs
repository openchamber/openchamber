import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const root = resolve(process.argv[2], 'build/server/lib');
const load = name => import(pathToFileURL(join(root, `${name}.js`)));
const { createSourceControlAuthStore } = await load('source-control/auth-storage');
const home = await mkdtemp(join(tmpdir(), 'git-account-'));
const filePath = join(home, 'auth.json');
const user = { id: 8, login: 'test', name: null };
const origin = 'https://git.example.invalid';
const host = 'enterprise.example.invalid';
const observations = [];
try {
  let renewals = 0;
  const store = createSourceControlAuthStore({
    filePath, now: () => 1000, async refreshOAuthToken(request) {
      assert.equal(request.origin, origin);
      renewals++;
      return { accessToken: 'next', expiresIn: 10000 };
    },
  });
  assert.ok(Object.isFrozen(store) && Object.isFrozen(store.github));
  assert.equal(store.section('gitlab').listAccounts, store.listAccounts);
  assert.equal(store.section('gitea'), store.section('gitea'));
  const read = async () => JSON.parse(await readFile(filePath, 'utf8'));
  const observed = async () => observations.push((await read()).version);
  const row = await store.setAccount(origin, { token: 'fixture', source: 'oauth', user, refreshToken: 'rotate', expiresIn: 5 });
  await observed();
  await Promise.all([store.readInstance(origin), store.readAccount(origin, row.id)]);
  assert.equal(renewals, 1);
  assert.equal((await store.readAccount(origin, row.id)).token, 'next');
  const gh = store.github;
  const [first, second] = await Promise.all(['oauth', 'pat'].map(source =>
    gh.setAccount(host, { accessToken: 'fixture', user, source })));
  assert.equal(first.accountId, first.id);
  assert.equal((await gh.readAccountAnyInstance(second.id, 1)).host, host);
  assert.equal(await gh.readAccount(host, second.id, 2), null);
  assert.equal((await gh.readInstance(host)).activeAccountId, second.id);
  assert.equal((await stat(filePath)).mode & 0o777, 0o600);
  await observed();
  assert.equal(await gh.markAccountInvalid(host, second.id), true);
  assert.equal((await gh.readInstance(host)).activeAccountId, first.id);
  assert.equal(await gh.removeAccount(host, second.id), false);
  await gh.setCliActive(host, true, 'login');
  assert.equal((await gh.readInstance(host)).cliLogin, 'login');
  await gh.setCliDisabled(host, true);
  assert.equal((await gh.readInstance(host)).cliActive, false);
  observations.push(await store.listOAuthAccounts());
  const marker = {};
  const value = { origin, user: { login: 'name', id: 'key' }, scope: '', token: 'fixture' };
  assert.equal(await store.importExtensionToken('ext-test', 'external', previous => {
    assert.equal(previous, null);
    return { result: marker, next: value };
  }), marker);
  await observed();
  assert.deepEqual((await store.listExtensionTokens())[0].value, value);
  await store.setSshUrl(origin, 'ssh://git.example.invalid:2222');
  await observed();
  observations.push(await store.listSshUrls());
  assert.equal(await store.dropSection('ext-test'), true);
  assert.equal(await store.dropSection('ext-test'), false);
  await store.setSshUrl(origin, null);
  await observed();
  const bad = await read();
  bad.providers.github.instances[host].credentials[0].revision = 0;
  await writeFile(filePath, JSON.stringify(bad));
  await assert.rejects(gh.readInstance(host), { code: 'INVALID_SOURCE_CONTROL_AUTH' });
  assert.deepEqual(await read(), bad);
  console.log(createHash('sha256').update(JSON.stringify(observations)).digest('hex'));
} finally {
  await rm(home, { force: true, recursive: true });
}
