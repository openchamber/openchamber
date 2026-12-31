import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib');
const load = name => import(pathToFileURL(join(root, `${name}.js`)));
const loader = await load('git/simple-git-loader');
const host = await load('git-process/index');
assert.equal(loader.simpleGitSpawnsThroughHelper, true);
assert.equal(globalThis.openchamberGitSpawn, host.spawnGit);
const dependency = import.meta.resolve('simple-git', pathToFileURL(join(root, 'git/simple-git-loader.js')));
assert.equal(loader.simpleGit, (await import(dependency)).simpleGit);
assert.match(await loader.simpleGit().raw(['--version']), /^git version /);
const input = Buffer.from([255, 0, 10, 128]);
const child = host.spawnGit('git', ['hash-object', '--stdin'], { stdio: 'pipe' });
assert.ok(child.stdout instanceof Readable && child.stdin instanceof Writable);
const chunks = [];
child.stdout.on('data', chunk => chunks.push(chunk));
const done = once(child, 'close');
child.stdin.end(input);
assert.equal((await done)[0], 0);
const output = await host.execGit('git', ['hash-object', '--stdin'], { input, encoding: 'buffer' });
assert.deepEqual(Buffer.concat(chunks), output.stdout);

const { changeRequestNetworkTarget } = await load('source-control/repository-network');
const { withStatusTimeout } = await load('source-control/status-timeout');
const members = [{}, {}];
const target = Symbol('target');
const calls = [];
const match = changeRequestNetworkTarget(members, target, (item, value) => {
  assert.equal(value, target);
  calls.push(item);
  return item === members[1];
});
assert.equal(match, members[1]);
assert.equal(calls.length, 2);
assert.equal(await withStatusTimeout(Promise.resolve(match), 'git'), match);
await assert.rejects(withStatusTimeout(Promise.reject(target), 'git'), error => error === target);

const origin = await load('source-control/origin-instance');
const hosts = await load('source-control/private-network-host');
assert.equal(hosts.isPrivateNetworkHost('git.lan.'), true);
assert.equal(origin.isInsecureHttpOrigin('http://[::1]'), false);
assert.equal(origin.ownedOriginInstance({ host: 'EXAMPLE.org', port: 443, knownInstances: ['?', 'https://example.org'] }), 'https://example.org');
const results = [output.stdout.toString('hex')];
const service = await load('git/service');
assert.equal((await load('git/index')).runGitCommand, service.runGitCommand);
results.push(service.parseRemoteListing(['a', 'b', 'c'], 'a\tfirst (fetch)\na\tlater (fetch)\nb\tb (fetch)\nb\tp (push)\nc\tc (push)\n'));
const { redactGitText, createGitRedactor } = await load('git/redaction');
const synthetic = ['a+b c'];
const redactor = createGitRedactor({ secrets: synthetic });
synthetic.length = 0;
const sanitized = redactor.error(Object.assign(new Error('a+b c'), { stdout: 'a%2Bb%20c', stderr: 'a%2Bb+c' }));
assert.equal(sanitized, '[redacted]\n[redacted]\n[redacted]');
const filtered = redactGitText('https://user:example@localhost/?token=sample). Authorization: Bearer sample\npassword=sample');
assert.doesNotMatch(filtered, /sample|example/);
results.push(filtered, redactGitText('😀'.repeat(20), { maxChars: 16 }));
const { isUnbornHeadTarget } = await load('git/unborn-head');
const trace = [];
const run = async function (args) {
  assert.equal(this, undefined);
  trace.push(args);
  return args[0] === 'rev-parse' ? { exitCode: 1 } : { success: true, stdout: 'refs/heads/topic\n' };
};
assert.equal(await isUnbornHeadTarget(run, 'topic'), true);
assert.equal(await isUnbornHeadTarget(run, 'main'), false);
await assert.rejects(isUnbornHeadTarget(() => { throw target; }), error => error === target);
results.push(trace);
const { unpushedCountCandidates } = await load('git/unpushed-count-candidates');
const branches = await unpushedCountCandidates({ async raw() { return 'refs/heads/a refs/remotes/x/a\nrefs/heads/b \n'; } });
assert.deepEqual(branches, new Set(['a']));
const work = await mkdtemp(join(tmpdir(), 'git-consumer-'));
try {
  process.env.SSH_AUTH_SOCK = join(work, 'isolated.sock');
  const command = (...options) => service.runGitCommand(work, ['hash-object', '--stdin'], ...options);
  const empty = await service.runGitCommand(work, ['--version']);
  assert.equal(empty.success, true);
  results.push(empty);
  for (const network of [undefined, false, true]) {
    const options = network === undefined ? {} : { network };
    for (const value of ['дані\n', new Uint8Array(input)]) {
      const actual = await command({ ...options, input: value });
      assert.equal(actual.success, true, actual.message);
      if (typeof value !== 'string') assert.equal(actual.stdout, output.stdout.toString());
      results.push(actual);
    }
    results.push(await service.runGitCommand(work, ['--version'], options));
  }
  const error = await service.runGitCommand(work, ['rev-parse', '--git-dir'], { local: true });
  assert.equal(error.success, false);
  results.push(error.exitCode, error.timedOut, error.spawnFailed);
  const overlay = { async forDirectory(directory) {
    assert.equal(this, overlay);
    assert.equal(directory, work);
    return { GIT_DIR: 'redirect', GIT_LITERAL_PATHSPECS: '1', GIT_CONFIG_VALUE_0: 'test', EXTRA: 'yes' };
  } };
  service.configureGitEnvironment(overlay);
  const environment = await service.buildGitEnv(work, false);
  service.configureGitEnvironment(null);
  results.push(environment.GIT_DIR, environment.GIT_LITERAL_PATHSPECS, environment.GIT_CONFIG_VALUE_0, environment.EXTRA);
} finally {
  await rm(work, { recursive: true, force: true });
}
const queue = (await load('git/serial-refresh')).createSerialRefresh({ maxConcurrent: 1 });
const barrier = Promise.withResolvers();
const first = queue.run('a', members[0], () => barrier.promise);
const follower = queue.run('a', members[0], async requests => requests);
assert.equal(queue.run('a', members[1], assert.fail), follower);
barrier.resolve(target);
assert.equal(await first, target);
const batch = await follower;
assert.equal(batch[0], members[0]);
assert.equal(batch[1], members[1]);
const api = await load('github/api-host');
const repo = { owner: 'Example', repo: 'Repo' };
assert.equal(api.repositoryOfApiUrl([repo], 'https://api.github.com/repos/example/repo', 'github.com'), repo);
for (const name of ['', 'ABC.GHE.COM.', '-org.ghe.com', 'api.abc.ghe.com', 'example.net']) {
  results.push(api.isGitHubEnterpriseCloudHost(name), api.gitHubApiBaseUrl(name), api.gitHubInstanceOfApiHost(name), api.isGitHubSshUser('abc', name));
}
for (const [family, label] of [['gerrit', 'Gerrit'], ['gitlab', 'GitLab'], ['gitea', 'Gitea']]) {
  const normalize = (await load(`${family}/instance`))[`normalize${label}Instance`];
  for (const value of ['HTTPS://Éxample.org:443/', 'http://10.0.0.1:8080', 'http://public.org', 'example.org/path', '']) {
    try { results.push(normalize(value)); } catch (error) { results.push(error.message); }
  }
}
const paths = await load('source-control/project-path');
results.push(paths.splitProjectPath('a/b/c'), paths.joinProjectPath('', 'x'), paths.allowsTopLevelProjects({ repositoryPath: 'path' }));
const { documentDataUrl } = await load('source-control/document-versions');
results.push(documentDataUrl(input), documentDataUrl(Buffer.alloc(0)));
const { withoutNoglob } = await load('git/network-env');
const env = { MSYS: 'a noglob b' };
assert.equal(withoutNoglob(env, 'linux'), env);
results.push(withoutNoglob(env, 'win32'), env);
const { isInsideOrSameDirectory, toGitPath } = await load('git/repository-paths');
results.push(isInsideOrSameDirectory('/a', '/ab'), isInsideOrSameDirectory('/a', '/a/..local'), toGitPath('a\\b'));
const { ghConfigDir } = await load('github/gh-config');
process.env.GH_CONFIG_DIR = 'configured';
results.push(ghConfigDir());
const { forkRemoteName } = await load('git/contributor-remote');
const { stripGitStartupWarnings } = await load('git/startup-warnings');
const { gitPatchForDiff } = await load('gitlab/diff-patch');
const { itemAccessOf, pullAccessOf } = await load('github/viewer-access');
results.push(['--äa!_  b--', '鳥', undefined, 'ABC', 'x-y'].map(forkRemoteName));
results.push(['Warning: first\r\n  extra\r\nwarning: second\nfatal: x', 'warning: only', 'warning: x\n \nfatal'].map(stripGitStartupWarnings));
for (const permission of [undefined, 'TRIAGE', 'WRITE', 'READ', 'ADMIN', null]) {
  results.push(itemAccessOf(permission), pullAccessOf(permission));
}
for (const file of [{ new_file: true }, { deleted_file: true }, { renamed_file: true }, {}]) {
  results.push(gitPatchForDiff({ ...file, old_path: '鳥', new_path: 'y', a_mode: '100644', b_mode: '100755', diff: '@@ test' }));
}
for (const name of ['git/network-execution-contracts', 'git/network-plan-contracts', 'git/credential-contracts',
  'gerrit/contracts', 'source-control/binding-service-contracts']) {
  assert.deepEqual(Object.keys(await load(name)), []);
}
console.log(JSON.stringify(results));
