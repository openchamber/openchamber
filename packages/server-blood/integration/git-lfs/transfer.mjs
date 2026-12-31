import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

// Run only through transfer.sh. Neither an ambient credential nor an external
// Git or LFS server should be available to any of these processes.
assert(Object.values(networkInterfaces()).flat().every(address => address.internal));
const base = process.cwd();
assert.equal(base, '/tmp/opencode');
const profile = `${base}/oc-profile-lfs`;
const root = `${base}/oc-project-lfs`;
const child = `${root}/vendor/child`;
const fixtures = [['child', child], ['root', root]];
const git = (cwd, ...args) => execFileSync('/usr/bin/git', [
  '-c', 'user.name=Fixture', '-c', 'user.email=t@example.invalid', ...args,
], { cwd }).toString().trim();
const hash = (data, format = 'hex') => createHash('sha256').update(data).digest(format);
const payload = name => Buffer.from(`${name}\0object\n`);
const uploaded = new Map();
const downloads = [];
const calls = [];
let pauseDownload;
const api = createServer({ key: readFileSync('key'), cert: readFileSync('cert') }, async (req, res) => {
  const { pathname, search } = new URL(req.url, host);
  const name = pathname.split('.')[0].slice(1);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const lfs = pathname.startsWith(`/${name}.git/info/lfs/`);
  const token = lfs ? `lfs-${name}` : 'parent';
  calls.push(pathname);
  if (!req.headers.authorization) return res.writeHead(401, { 'www-authenticate': 'Basic realm="fixture"' }).end();
  assert(req.headers.authorization === `Basic ${Buffer.from(`oauth2:${token}`).toString('base64')}`, 'wrong credential');
  if (lfs) {
    const oid = hash(payload(name));
    if (pathname.endsWith('/objects/batch')) {
      const { operation, objects } = JSON.parse(body);
      assert.deepEqual(objects.map(object => object.oid), [oid]);
      const href = `${host}/${name}.git/info/lfs/${oid}`;
      return res.writeHead(200, { 'content-type': 'application/vnd.git-lfs+json' }).end(JSON.stringify({
        transfer: 'basic', objects: [{ ...objects[0], actions: { [operation]: { href } } }],
      }));
    }
    assert.equal(pathname, `/${name}.git/info/lfs/${oid}`);
    if (req.method === 'PUT') {
      assert.deepEqual(body, payload(name));
      uploaded.set(name, body);
      return res.end();
    }
    assert.equal(req.method, 'GET');
    if (pauseDownload) {
      const notify = pauseDownload;
      pauseDownload = undefined;
      notify({ name, disconnected: once(res, 'close') });
      return;
    }
    downloads.push(name);
    return res.end(uploaded.get(name));
  }
  if (req.method === 'POST') assert(uploaded.has(name), 'ref published before object');
  const output = execFileSync('/usr/bin/git', ['http-backend'], { input: body, env: {
    ...process.env, GIT_PROJECT_ROOT: base, GIT_HTTP_EXPORT_ALL: '1', REMOTE_USER: 'test',
    PATH_INFO: pathname, QUERY_STRING: search.slice(1), REQUEST_METHOD: req.method,
    CONTENT_TYPE: req.headers['content-type'] || '', CONTENT_LENGTH: String(body.length),
  } });
  const end = output.indexOf('\r\n\r\n');
  for (const line of output.subarray(0, end).toString().split('\r\n')) {
    const [key, value] = line.split(': ');
    if (key === 'Status') res.statusCode = Number(value.split(' ')[0]);
    else res.setHeader(key, value);
  }
  res.end(output.subarray(end + 4));
});
api.listen(0, '127.0.0.1');
await once(api, 'listening');
const host = `https://127.0.0.1:${api.address().port}`;
const endpoint = name => `${host}/${name}.git`;
const account = key => `occred:v1:gitlab:${key}`;
const credential = key => ({
  transport: 'https', credentialAccount: { instance: host, provider: 'gitlab', accountId: account(key) },
});

function seed(name, directory) {
  git(base, 'init', '--bare', '-qb', 'main', `${name}.git`);
  git(base, 'init', '-qb', 'main', directory);
  git(directory, 'remote', 'add', 'origin', endpoint(name));
  const data = payload(name);
  const oid = hash(data);
  const storage = `${directory}/.git/lfs/objects/${oid.slice(0, 2)}/${oid.slice(2, 4)}`;
  mkdirSync(storage, { recursive: true });
  writeFileSync(`${storage}/${oid}`, data);
  writeFileSync(`${directory}/asset.bin`, `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${data.length}\n`);
  writeFileSync(`${directory}/.gitattributes`, '*.bin filter=lfs diff=lfs merge=lfs -text\n');
  if (name === 'root') {
    writeFileSync(`${root}/.gitmodules`, `[submodule "vendor/child"]\n path = vendor/child\n url = ${endpoint('child')}\n`);
    git(root, 'update-index', '--add', '--cacheinfo', '160000', git(child, 'rev-parse', 'HEAD'), 'vendor/child');
    git(root, 'add', '.gitmodules');
  }
  git(directory, 'add', '.gitattributes', 'asset.bin');
  git(directory, 'commit', '-qm', 'seed');
  // Metadata written by a preceding authenticated git-lfs fetch.
  git(directory, 'config', 'lfs.repositoryformatversion', '0');
  git(directory, 'config', `lfs.${endpoint(name)}/info/lfs/.access`, 'basic');
}

async function exercise(name, directory) {
  const token = randomUUID();
  const server = spawn(process.argv[2], [], { env: {
    ...process.env, HOME: profile, XDG_CONFIG_HOME: profile, OPENCHAMBER_LOCAL_DIRECTORY: directory,
    OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_GIT_WRITES: '1',
    OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS: '1', OPENCHAMBER_DATA_DIR: profile,
  } });
  const exit = once(server, 'exit');
  try {
    const line = await createInterface({ input: server.stderr })[Symbol.asyncIterator]().next();
    const origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
    assert(origin, line.value);
    async function ask(route, body) {
      const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
      if (route.startsWith('git/')) headers['x-opencode-directory'] = directory;
      const path = route.startsWith('git/') ? `${route}?directory=${directory}` : `source-control/${route}`;
      const res = await fetch(`${origin}/api/${path}`, { method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body) });
      const reply = await res.json();
      assert(res.ok, `${route}: ${res.status} ${reply.code ?? reply.error}`);
      return reply;
    }
    const { repositoryId, configRevision, remotes } = await ask(`repository-context?directory=${directory}`);
    const common = { expectedRepositoryId: repositoryId, expectedConfigRevision: configRevision, directory };
    const point = remotes[0].fetch;
    let { revision } = await ask('binding/transport', {
      ...common, expectedRevision: 0, expectedFetchFingerprint: point.fingerprint, expectedPushFingerprint: point.fingerprint,
      remote: 'origin', ...credential('parent'),
    });
    async function planOperation(operation) {
      const request = { operation, directory, repositoryId, configRevision, bindingRevision: revision,
        remote: { name: 'origin', endpoint: point } };
      if (operation === 'push') Object.assign(request, {
        transportMode: 'managed', sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main',
      });
      return ask('git/network-operations', request);
    }
    async function execute(operation) {
      const plan = await planOperation(operation);
      const result = await ask(`git/network-operations/${plan.operationId}/execute`, {});
      assert.deepEqual(readdirSync(profile).filter(file => file.startsWith('lfs-')), []);
      return result;
    }
    calls.length = 0;
    const denied = await execute('push');
    assert.equal(denied.state, 'failed');
    assert.equal(denied.error.code, 'AUTHENTICATION_REQUIRED');
    assert.deepEqual(calls, [], 'parent grant was enough to contact a server');
    const grants = name === 'root' ? [['.', 'root'], ['vendor/child', 'child']] : [['.', 'child']];
    for (const [path, target] of grants) {
      const saved = await ask('binding/auxiliary', {
        ...common, ...credential(`lfs-${target}`), operation: 'configure', kind: 'lfs', path,
        parentRemote: 'origin', expectedRevision: revision, expectedParentFingerprint: point.fingerprint,
        expectedEndpointFingerprint: hash(`${endpoint(target)}/info/lfs`, 'base64url'),
      });
      revision = saved.revision;
    }
    if (name === 'root' && !existsSync('/usr/bin/git-lfs') && !existsSync('/bin/git-lfs')) {
      renameSync('bin/git-lfs', 'bin/offline');
      try {
        const missing = await execute('push');
        assert.equal(missing.state, 'failed');
        assert.equal(missing.error.code, 'GIT_LFS_CLIENT_MISSING');
        assert.deepEqual(calls, []);
      } finally {
        renameSync('bin/offline', 'bin/git-lfs');
      }
    }
    const published = await execute('push');
    assert.equal(published.state, 'succeeded', JSON.stringify(published.error));
    assert.equal(git(`${base}/${name}.git`, 'rev-parse', 'HEAD'), git(directory, 'rev-parse', 'HEAD'));
    assert.deepEqual(uploaded.get(name), payload(name));
    rmSync(`${directory}/.git/lfs`, { recursive: true });
    if (name === 'root') {
      calls.length = 0;
      const missing = await execute('checkout-hydration');
      assert.equal(missing.state, 'failed');
      assert.equal(missing.error.code, 'GIT_LFS_CLIENT_MISSING');
      assert.equal(missing.hydration.status, 'client-missing');
      assert.deepEqual(missing.hydration.lfs.map(item => [item.path, item.status]).sort(),
        [['.', 'client-missing'], ['vendor/child', 'client-missing']]);
      assert.deepEqual(calls, [], 'LFS contacted the server without a clean filter');
      for (const [, dir] of fixtures) assert.match(readFileSync(`${dir}/asset.bin`, 'utf8'), /^version https:\/\/git-lfs/);
      const clean = command => writeFileSync(`${profile}/.gitconfig`, `[filter "lfs"]\n\tclean = ${command}\n`, { mode: 0o600 });
      clean('git-lfs clean -- %f');
      const stale = await planOperation('checkout-hydration');
      clean(`touch ${base}/ran-filter`);
      await assert.rejects(ask(`git/network-operations/${stale.operationId}/execute`, {}), /409 REMOTE_CHANGED/);
      assert.equal(existsSync(`${base}/ran-filter`), false, 'checkout ran the substituted command');
      assert.deepEqual(calls, [], 'checkout used a stale configuration');
      clean('git-lfs clean -- %f');
      const { operationId } = await planOperation('checkout-hydration');
      const pending = new Promise(resolve => { pauseDownload = resolve; });
      const route = `git/network-operations/${operationId}`;
      const pointer = readFileSync(`${root}/asset.bin`);
      const executing = ask(`${route}/execute`, {});
      const timeout = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('LFS cancellation timed out')), 15000).unref();
      });
      const started = await Promise.race([pending, timeout, executing.then(() => assert.fail('GET never started'))]);
      assert.equal(started.name, 'root');
      writeFileSync(`${root}/asset.bin`, 'local change');
      writeFileSync(`${root}/untracked`, 'keep');
      const [cancelled, resultAfterCancel] = await Promise.race([
        Promise.all([ask(`${route}/cancel`, {}), executing, started.disconnected]), timeout,
      ]);
      assert.equal(cancelled.state, 'cancelled');
      assert.equal(resultAfterCancel.hydration.status, 'cancelled');
      assert.equal(resultAfterCancel.hydration.lfs[0].error.code, 'CANCELLED');
      assert.equal(readFileSync(`${root}/asset.bin`, 'utf8'), 'local change');
      assert.equal(readFileSync(`${root}/untracked`, 'utf8'), 'keep');
      assert.deepEqual(downloads, []);
      assert.deepEqual(readdirSync(profile).filter(file => file.startsWith('lfs-')), []);
      const audit = JSON.parse(readFileSync(`${profile}/source-control-audit.json`, 'utf8'));
      const records = Object.values(audit.records).filter(row => row.id.startsWith(`git:${operationId}:auxiliary:`));
      assert.equal(records.length, 1);
      assert.equal(records[0].state, 'cancelled');
      assert.equal(records[0].result.errorCode, 'CANCELLED');
      assert.deepEqual(records[0].target.auxiliaries, [{ kind: 'lfs', endpointFingerprint: hash(`${endpoint(name)}/info/lfs`, 'base64url') }]);
      writeFileSync(`${root}/asset.bin`, pointer);
      const result = await execute('checkout-hydration');
      assert.equal(result.state, 'succeeded', JSON.stringify(result.hydration));
      assert.deepEqual(downloads.sort(), ['child', 'root']);
      for (const [key, dir] of fixtures) assert.deepEqual(readFileSync(`${dir}/asset.bin`), payload(key));
    }
  } finally {
    server.kill();
    await exit;
  }
}

try {
  mkdirSync(profile, { mode: 0o700 });
  const credentials = ['parent', 'lfs-root', 'lfs-child'].map((token, i) => ({
    token, credentialId: account(token), providerUserId: `${host}#${i + 1}`, source: 'pat', revision: 1,
    user: { id: i + 1, login: token }, status: 'valid',
  }));
  const instance = { activeCredentialId: account('parent'), credentials };
  writeFileSync(`${profile}/source-control-auth.json`, JSON.stringify({
    version: 4, providers: { gitlab: { instances: { [host]: instance } } },
  }));
  for (const [name, dir] of fixtures) {
    seed(name, dir);
    await exercise(name, dir);
  }
  console.log('Git LFS: 2 denied pushes, 2 authenticated uploads before refs, missing and changed filters refused, cancelled GET audited, 2 verified downloads');
} finally {
  api.close();
}
