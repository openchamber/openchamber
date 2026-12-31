import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'linear-local-'));
  process.env.OPENCHAMBER_DATA_DIR = dir;
  const load = name => import(pathToFileURL(path.resolve(root, `lib/${name}.js`)));
  const api = await load('linear/auth');
  const { subscribeFilePublication } = await load('shared/file-publication');
  const file = path.join(dir, 'linear-auth.json');
  const events = [];
  const stop = subscribeFilePublication(file, hint => events.push(hint));
  try {
    assert.equal(api.getLinearAuthFilePath(), file);
    assert.deepEqual(api.listLinearOAuthAccounts(), []);
    await fs.writeFile(file, JSON.stringify({ accessToken: ' local ', user: { id: 'alice', displayName: ' A ' }, createdAt: 12 }));
    const accounts = api.listLinearOAuthAccounts();
    assert.deepEqual(events, []);
    assert.equal(api.getLinearAuth().workspaceId, 'user:alice');
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
    const org = { id: 'org', name: ' Org ' };
    const other = api.setLinearAuth({ organization: org, user: null, accessToken: 'other', refreshToken: 'test',
      authorizedAt: 42, expiresAt: 120001 }, { activate: false });
    assert.equal(other.current, false);
    assert.equal(api.activateLinearAuth(' org '), true);
    assert.equal(api.setLinearAuth({ accessToken: 'updated' }, { activate: false }).refreshToken, 'test');
    const status = api.toLinearPublicStatus(api.getLinearAuth());
    assert.equal(status.workspaces.length, 2);
    assert.equal(status.workspaces[1].authorizedAt, 42);
    assert.equal(JSON.stringify(status).includes('Token'), false);
    assert.equal(api.isLinearAccessTokenStale(other.expiresAt, 1), true);
    assert.equal(api.isLinearAccessTokenStale(other.expiresAt, 0), false);
    assert.equal(api.clearLinearAuth(), true);
    assert.equal(api.getLinearAuth().workspaceId, 'user:alice');
    assert.equal(api.clearLinearAuth(), true);
    await assert.rejects(fs.stat(file), { code: 'ENOENT' });
    await fs.writeFile(file, '{"workspaces":[null]}');
    assert.throws(() => api.listLinearOAuthAccounts(), /unavailable/);
    assert.equal(api.getLinearAuth(), null);
    await api.setLinearSessionCommentsEnabled(true);
    assert.equal(api.getLinearSessionCommentsEnabled(), true);
    return { events, status, accounts };
  } finally {
    stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Linear workspace migration, account listing, permissions, switching and publication match');
