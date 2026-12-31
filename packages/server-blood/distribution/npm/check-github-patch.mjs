import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const path = resolve(process.argv[2], 'build/server/lib/github/change-request-patch.js');
const { readGitHubChangeRequestPatch, readGitHubChangeRequestFile } = await import(pathToFileURL(path));
const repo = { owner: 'my', repo: 'fork', host: 'github.com' };
const sourceRepo = { owner: 'main', repo: 'upstream' };
const input = { session: { accountId: 'local' }, directory: '/test', remote: 'origin', number: 42, sourceRepo, path: 'a', previousPath: 'before' };
const calls = [];
const identity = { accountId: 'local' };
let invalidated;
const octokit = { async request(route, vars) {
  assert.equal(this, octokit);
  calls.push({ route, vars });
  if (route.includes('/pulls/')) return { data: vars.headers ? 'diff --git a b' : { head: { sha: 'a'.repeat(40) }, base: { sha: 'b'.repeat(40) } } };
  if (route.includes('/compare/')) return { data: { merge_base_commit: { sha: 'c'.repeat(40) } } };
  if (route.includes('/contents/')) return { data: vars.headers ? vars.path : { sha: vars.ref } };
  return { data: { encoding: 'base64', content: 'AQI=' } };
} };
const deps = {
  resolveGitHubRepoFromDirectory: async () => ({ repo }),
  getOctokitForAccountId: async (accountId, hooks) => {
    assert.equal(accountId, 'local');
    await hooks.onUnauthorized(identity, false);
    assert.equal(invalidated, identity);
    return { octokit };
  },
  async onAccountUnavailable(value) { assert.equal(this, deps); invalidated = value; },
  resolveRepoNetwork: async (client, dir, remote, options) => {
    assert.equal(client, octokit);
    assert.deepEqual(options, { strictErrors: true });
    return [repo, sourceRepo];
  },
};
const patch = await readGitHubChangeRequestPatch(input, deps);
assert.equal(patch.meta.owner, 'main');
assert.deepEqual(await readGitHubChangeRequestFile(input, deps), { original: 'before', modified: 'a' });
assert.deepEqual(await readGitHubChangeRequestFile({ ...input, binary: true, status: 'A' }, deps), { original: '', modified: 'data:application/octet-stream;base64,AQI=' });
deps.resolveRepoNetwork = async () => null;
await assert.rejects(readGitHubChangeRequestPatch(input, deps), { code: 'PULL_REQUEST_REPOSITORY_MISMATCH', statusCode: 409 });
repo.host = ' Enterprise.Invalid ';
deps.getOctokitForHost = host => { assert.equal(host, 'enterprise.invalid'); return octokit; };
assert.deepEqual(await readGitHubChangeRequestPatch({ ...input, linked: true }, deps), patch);
octokit.request = () => ({ data: 'invalid' });
await assert.rejects(readGitHubChangeRequestPatch({ ...input, linked: true }, deps), { code: 'ERR_ASSERTION' });
console.log(JSON.stringify({ calls, patch }));
