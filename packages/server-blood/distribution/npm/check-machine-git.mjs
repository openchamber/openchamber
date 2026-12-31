import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=T', '-c', 'user.email=t@local.test', ...args], { encoding: 'utf8' }).trim();

function serve(root, seen) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://local');
    seen.push(req.headers.authorization ?? null);
    if (url.pathname.startsWith('/private')) return res.writeHead(401, { 'www-authenticate': 'Basic' }).end();
    const child = spawn('git', ['http-backend'], { env: { ...process.env, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1',
      PATH_INFO: url.pathname, QUERY_STRING: url.search.slice(1), REQUEST_METHOD: req.method, REMOTE_ADDR: '127.0.0.1',
      CONTENT_TYPE: req.headers['content-type'] ?? '', HTTP_CONTENT_ENCODING: req.headers['content-encoding'] ?? '',
      GIT_PROTOCOL: req.headers['git-protocol'] ?? '' } });
    req.pipe(child.stdin);
    const chunks = [];
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.on('close', () => {
      const output = Buffer.concat(chunks);
      const split = output.indexOf('\r\n\r\n');
      const headers = Object.fromEntries(output.toString('latin1', 0, split).split('\r\n').map(line => line.split(/: (.*)/s, 2)));
      res.writeHead(Number.parseInt(headers.Status ?? '200', 10), headers).end(output.subarray(split + 4));
    });
  });
  return server.listen(0, '127.0.0.1');
}
async function exercise(file) {
  const { satelliteGit, shareSatelliteCredentials } = await import(pathToFileURL(file));
  const root = await mkdtemp(join(tmpdir(), 'oc-satellite-git-'));
  const seen = [];
  const server = serve(root, seen);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const signal = new AbortController().signal;
  const plain = value => JSON.parse(JSON.stringify(value ?? null).replaceAll(root, '/root').replaceAll(origin, 'http://origin')
    .replace(/(\.openchamber-clone-)\w+/g, '$1x'));
  const result = [];
  let leases = 0, releases = 0;
  try {
    git(root, 'init', '-q', '-b', 'main', 'source');
    const source = join(root, 'source');
    const commit = async text => {
      await writeFile(join(source, 'file'), text);
      git(source, 'add', '.');
      git(source, '-c', 'commit.gpgsign=false', 'commit', '-qm', text);
      git(source, 'push', '-q', '../team.git', '--all');
      return git(source, 'rev-parse', 'HEAD');
    };
    git(root, 'init', '-q', '--bare', '-b', 'main', 'team.git');
    git(root, 'init', '-q', '--bare', '-b', 'main', 'empty.git');
    const first = await commit('one');
    git(source, 'branch', 'topic');
    shareSatelliteCredentials(async (url, cwd, env) => {
      leases++;
      return { args: ['-c', 'http.extraHeader=Authorization: Basic local'], env, secrets: ['local'], release: async () => { releases++; } };
    });
    const directory = join(root, 'clone');
    assert.deepEqual(await satelliteGit.clone(`${origin}/team.git`, directory, signal), { ok: true });
    assert.equal(git(directory, 'rev-parse', 'HEAD'), first);
    assert(seen.length && seen.every(value => value === 'Basic local'));
    assert.deepEqual(await satelliteGit.clone(`${origin}/empty.git`, join(root, 'blank'), signal), { ok: true });
    assert.equal((await satelliteGit.clone('ext::sh -c true', join(root, 'bad'), signal)).ok, false);
    const refused = await satelliteGit.clone(`${origin}/private.git`, join(root, 'private'), signal);
    assert.equal(refused.ok, false);
    result.push(plain(refused));
    await assert.rejects(access(join(root, 'private')));
    assert(!(await readdir(root)).some(name => name.startsWith('.openchamber-clone-')), 'a failed clone left its staging folder');

    const identity = await satelliteGit.identityOf(directory);
    result.push(plain(identity).replace(/:\d+/, ''), plain(await satelliteGit.topLevel(directory)));
    assert.equal((await satelliteGit.localStart(directory, identity)).ref, 'HEAD');
    const second = await commit('two');
    const fetched = await satelliteGit.fetch(directory, identity, signal);
    assert.equal(fetched.start?.commit, second);
    assert.equal((await satelliteGit.localStart(directory, identity)).commit, second);
    assert.equal(git(directory, 'rev-parse', 'HEAD'), first, 'a fetch moved the checkout');
    assert.equal(await satelliteGit.localStart(directory, identity, 'missing'), null);
    assert.equal((await satelliteGit.localStart(directory, identity, 'origin/topic')).commit, first);

    git(directory, 'config', '--add', 'remote.origin.fetch', '^refs/heads/main');
    const before = git(directory, 'rev-parse', 'refs/remotes/origin/main');
    const third = await commit('three');
    assert.equal((await satelliteGit.fetch(directory, identity, signal)).start?.commit, third);
    result.push(before === git(directory, 'for-each-ref', '--format=%(objectname)', 'refs/remotes/origin/main'));

    const used = leases;
    git(directory, 'config', `url.${origin}/other/.insteadOf`, `${origin}/team`);
    const redirected = await satelliteGit.fetch(directory, identity, signal);
    assert.equal(leases, used, 'a rewritten address received the credential');
    result.push(redirected.ok);
    git(directory, 'config', '--remove-section', `url.${origin}/other/`);
    result.push(plain(await satelliteGit.fetch(directory, 'forge.test/other/team', signal)));
    const abort = new AbortController();
    abort.abort();
    await satelliteGit.fetch(directory, identity, abort.signal).then(value => assert.equal(value.ok, false), () => undefined);
    assert.equal(leases, releases);
    return result;
  } finally {
    shareSatelliteCredentials(null);
    server.close(); server.closeAllConnections();
    await rm(root, { recursive: true, force: true });
  }
}
const path = 'lib/nodes/satellites-git.js';
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${path}`)), await exercise(resolve(reference, path)));
console.log('Satellite Git clones, private start refs, exclusions, credentials, rewritten addresses and cleanup match');
