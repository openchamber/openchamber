import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = await mkdtemp(join(tmpdir(), 'forge-identity-'));
Object.assign(process.env, { OPENCHAMBER_DATA_DIR: join(root, 'data'), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
try {
  const api = await import(pathToFileURL(resolve(process.argv[2], 'lib/source-control/repository-identity.js')));
  const git = (...args) => execFileSync('git', args, { cwd: root });
  git('init', '-b', 'main');
  git('remote', 'add', 'local', './local');
  git('remote', 'add', 'origin', 'https://test@forge.invalid/owner/name?ref=dev');
  const id = await api.resolveRepositoryId(root);
  const identity = await api.resolveRepositoryIdentity(root);
  assert.equal(identity.supported, true);
  assert.equal(id.repositoryId, identity.repositoryId);
  assert.deepEqual(identity.remotes.map(row => row.name), ['origin']);
  assert.equal(identity.remotes[0].fetch.displayUrl, 'https://forge.invalid/owner/name');
  assert(!('rawUrl' in identity.remotes[0].fetch));
  const calls = [];
  const privateIdentity = await api.createPrivateRepositoryIdentityResolver({
    getTransportRevision: async dir => { assert.equal(dir, root); calls.push('transport'); return 'rev'; },
  })(root);
  assert.equal(privateIdentity.configRevision, identity.configRevision);
  assert.equal(privateIdentity.transportRevision, 'rev');
  assert.equal(privateIdentity.remotes[0].fetch.rawUrl, 'https://test@forge.invalid/owner/name?ref=dev');
  const planned = await api.resolveRepositoryIdentity(root, { name: 'another', url: 'https://other.invalid/app' });
  assert.notEqual(planned.configRevision, identity.configRevision);
  const unsupported = { supported: false, reason: 'missing' };
  assert.equal(await api.createRepositoryIdResolver({ resolveGitPaths: async () => unsupported })(root), unsupported);
  console.log(JSON.stringify({ remotes: identity.remotes, planned: planned.remotes, calls }));
} finally {
  await rm(root, { force: true, recursive: true });
}
