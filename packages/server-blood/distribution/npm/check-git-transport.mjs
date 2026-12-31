import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib/git');
const load = name => import(pathToFileURL(resolve(root, `${name}.js`)));
const transport = await load('managed-transport');
const resolver = await load('credential-resolver');
const { isSafeTransferEndpoint } = await load('transfer-endpoint');
const { loopbackHttpPermitted } = await load('loopback-http');
const providers = { list() {
  assert.equal(this, providers);
  return [{ presentation: { instances: { allowLoopbackHttp: true } } }];
} };
const results = [];
for (const host of ['127.00.01.02', '127.001.2.3', '127.255.0.1', '127.256.0.1', '[::1]', 'localhost', 'example.org']) {
  results.push(loopbackHttpPermitted(host, providers));
}
for (const endpoint of ['https://Example.org/org/project.git', 'git@example.org:path/repo', 'ssh://git@host:2222/path',
  'https://user@host/x', 'http://localhost:3000/q', 'https://a/%2F', 'https://a/x?key=y', 'https://a/..',
  'http://git.lan/x', 'x:-bad', 'x:y/z', 'ssh://host:42/%E2%9C%93']) {
  results.push(isSafeTransferEndpoint(endpoint, providers, { confirmedHttp: ['http://git.lan'] }));
  try { results.push(resolver.normalizeGitRemoteEndpoint(endpoint)); } catch (error) { results.push(error.message); }
}
const url = 'https://example.org/org/repo';
const lfs = resolver.normalizeGitRemoteEndpoint(`${url}.git/info/lfs`);
const aliases = resolver.gitLfsCredentialEndpointAliases(lfs, url);
assert.ok(Object.isFrozen(aliases) && Object.isFrozen(aliases[0]));
results.push(aliases);
const ref = resolver.createHttpsCredentialReference({ provider: 'gitlab', instance: 'https://example.org',
  credentialId: 'ref', credentialRevision: 7, providerUserId: 'example#7' });
results.push(ref, resolver.parseGitCredentialReference(ref), resolver.parseGitCredentialReference(resolver.createSshCredentialReference('test')));
const keys = ['http.proxy', 'credential.x.helper', 'http.example.sslVerify', 'other.key', 'http.test.sslCertType'];
for (const platform of ['linux', 'win32']) {
  const env = transport.managedEnvironment({ HOME: 'home', GIT_TRACE2_PERF: 'x', Git_Ssh: 'value', PATH: 'example' }, platform);
  const result = await transport.managedTransferConfig(env, 'https', platform, async variables => {
    assert.equal(variables, env);
    return keys;
  });
  assert.equal(result.configuredKeys, keys);
  assert.equal(result.env, env);
  results.push(env, transport.managedBaseConfigArgs(platform));
}
await assert.rejects(transport.managedTransferConfig({}, 'ssh', 'linux', async () => ['url.x.insteadOf']), { status: 501 });
results.push(transport.managedHttpsConfigArgs(url, keys), transport.managedHttpsConfigEnv(url, keys));
const { readPathDiffShowingConflictAgainstHead, assertPathHasNoMergeConflict } = await load('conflict-diff');
const git = { async raw(args) {
  assert.equal(this, git);
  results.push(args);
  return args.includes('HEAD') ? 'ordinary' : 'diff --cc test';
} };
assert.equal(await readPathDiffShowingConflictAgainstHead(git, ['diff', '--cached'], ['--', 'test']), 'ordinary');
await assert.rejects(assertPathHasNoMergeConflict(git, 'A'), /merge conflict/);
console.log(createHash('sha256').update(JSON.stringify(results)).digest('hex'));
