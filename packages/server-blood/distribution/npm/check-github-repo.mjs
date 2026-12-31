import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/github/${name}.js`)));
const root = mkdtempSync(join(tmpdir(), 'github-repository-'));
Object.assign(process.env, { HOME: root, GH_CONFIG_DIR: root, OPENCHAMBER_DATA_DIR: root, XDG_CONFIG_HOME: root, GIT_CONFIG_NOSYSTEM: '1' });
for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_HOST', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_CONFIG_GLOBAL']) delete process.env[name];
try {
  const { parseGitHubRemoteUrl, canonicalRepository, resolveGitHubRepoFromDirectory } = await load('repo/index');
  const { resolveRepoNetwork } = await load('repo/fork-detection');
  const urls = ['git@github.com:o/r.git', 'https://github.com/o/r.git/', 'ssh://git@github.com/o/r', 'http://example.invalid/o/r', 'bad@github.com:o/r', 'a:b:c/r', null, 2];
  const parsed = urls.map(parseGitHubRemoteUrl);
  assert.deepEqual(parsed[0], parsed[1]);
  assert.equal(parsed[4], null);
  assert.equal(canonicalRepository(parsed[0], { owner: { login: 'O' }, name: 'R' }), parsed[0]);
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('remote', 'add', 'origin', urls[0]);
  git('remote', 'add', 'alias', 'git@work:o/r.git');
  const alias = await resolveGitHubRepoFromDirectory(root, 'alias', async (host, user) => {
    assert.equal(host, 'work');
    assert.equal(user, 'git');
    return 'github.com';
  });
  assert.deepEqual(alias.repo, parsed[0]);
  let reads = 0;
  const parent = { owner: { login: 'base' }, name: 'repo' };
  const metadata = { fork: true, owner: { login: 'renamed' }, name: 'repo', parent, source: parent };
  const client = { openChamberCacheIdentity: 'a', rest: { repos: { async get(route) {
    assert.deepEqual(route, { owner: 'o', repo: 'r' });
    reads++;
    return { data: metadata };
  } } } };
  const strict = () => resolveRepoNetwork(client, root, 'origin', { strictErrors: true });
  const network = await strict();
  assert.equal(network.length, 2);
  assert.deepEqual(network[0].renamedFrom, { owner: 'o', repo: 'r' });
  await strict();
  assert.equal(reads, 1);
  client.openChamberCacheIdentity = 'b';
  await strict();
  assert.equal(reads, 2);
  client.openChamberCacheIdentity = '';
  client.rest.repos.get = async () => ({ data: { fork: true } });
  await assert.rejects(strict(), /invalid fork metadata/);
  const rejected = { status: 403 };
  client.rest.repos.get = async () => { throw rejected; };
  await assert.rejects(strict(), e => e === rejected);
  assert.equal((await resolveRepoNetwork(client, root))[0].source, 'origin');
  console.log(JSON.stringify({ parsed, alias, network }));
} finally {
  rmSync(root, { force: true, recursive: true });
}
