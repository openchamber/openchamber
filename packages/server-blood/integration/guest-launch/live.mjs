import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { appendFileSync, cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { createInterface } from 'node:readline';

const tmp = process.env.HOME;
assert.match(tmp, /^\/tmp\/opencode\/extension\.[a-zA-Z0-9]+$/);
const project = `${tmp}/project`;
const profile = `/tmp/opencode/oc-profile-${randomUUID()}`;
const work = `${tmp}/org/quiet-panel.git`;
const source = '../../../server-blood-checks/contracts/quiet-panel';
const builtins = process.argv[3] === '--builtins';
const sources = process.argv[4] === '--sources';
const shelf = 'openchamber-builtin-shelf';
for (const path of [project, profile, work, `${profile}/home/.config/opencode`]) mkdirSync(path, { recursive: true, mode: 0o700 });
const git = (...args) => execFileSync('git', ['-C', work, ...args]);
git('init', '-q', '-b', 'main');
git('config', 'uploadpack.allowFilter', 'true');
git('config', 'uploadpack.allowReachableSHA1InWant', 'true');
function panel(dir, version) {
  cpSync(`${source}/${version}`, dir, { recursive: true });
  mkdirSync(`${dir}/assets`, { recursive: true });
  appendFileSync(`${dir}/index.html`, '<script src="assets/view.js"></script>');
  writeFileSync(`${dir}/assets/view.js`, `document.title = '${version}';`);
  writeFileSync(`${dir}/assets/pixel.png`, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));
}
function publish(version) {
  panel(work, version);
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', version);
}
publish('first');
let zipHits = 0;
const remote = createServer({ cert: readFileSync(`${tmp}/cert`), key: readFileSync(`${tmp}/key`) }, async (req, res) => {
  const { pathname, search } = new URL(req.url, 'https://extensions.test');
  if (sources && pathname.endsWith('.ZIP')) {
    assert.equal(req.headers.authorization, undefined);
    zipHits++;
    if (pathname === '/bad.ZIP') return res.end('not a zip');
    if (pathname === '/large.ZIP') return res.writeHead(200, { 'Content-Length': 20971521 }).end();
    assert.equal(search, '?release=1');
    return res.writeHead(302, { location: pathname === '/private.ZIP' ? 'https://localhost/archive' : '/archive' }).end();
  }
  if (sources && pathname === '/archive') {
    assert.equal(req.headers.authorization, undefined);
    return res.end(git('archive', '--format=zip', '--prefix=panel/', 'HEAD'));
  }
  assert.ok(['/org/quiet-panel.git/info/refs', '/org/quiet-panel.git/git-upload-pack'].includes(pathname));
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const input = Buffer.concat(chunks);
  const data = execFileSync('git', ['http-backend'], { input, env: {
    HOME: tmp, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_PROJECT_ROOT: tmp, GIT_HTTP_EXPORT_ALL: '1',
    PATH_INFO: pathname, QUERY_STRING: search.slice(1), REQUEST_METHOD: req.method,
    HTTP_GIT_PROTOCOL: req.headers['git-protocol'] ?? '',
    CONTENT_TYPE: req.headers['content-type'] ?? '', CONTENT_LENGTH: String(input.length),
  } });
  const end = data.indexOf('\r\n\r\n');
  for (const header of data.subarray(0, end).toString().split('\r\n')) {
    const split = header.indexOf(': ');
    res.setHeader(header.slice(0, split), header.slice(split + 2));
  }
  res.end(data.subarray(end + 4));
});
remote.listen(0, '11.0.0.1');
await once(remote, 'listening');
const url = `https://extensions.test:${remote.address().port}/org/quiet-panel.git`;
const token = randomUUID();
const serverId = randomUUID();
const id = 'quiet-panel';
const releases = () => readdirSync(profile).filter(name => name.startsWith('guest-release-'));
async function run(check, enterprise = false) {
  const child = spawn(process.argv[2], [], { env: {
    HOME: `${profile}/home`, PATH: '/nonexistent', XDG_STATE_HOME: process.env.XDG_STATE_HOME,
    OPENCHAMBER_LOCAL_DIRECTORY: project, OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: token,
    OPENCHAMBER_LOCAL_SERVER_ID: serverId, OPENCHAMBER_LOCAL_OPENCODE_HOME: `${profile}/home`,
    OPENCHAMBER_ENTERPRISE_MODE: enterprise ? '1' : undefined,
  } });
  const exit = once(child, 'exit');
  try {
    const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
    assert.ok(base, value);
    await check(async (path = '', method = 'GET', body, status = 200) => {
      const binary = Buffer.isBuffer(body);
      const response = await fetch(`${base}/api/guests${path}`, {
        method, headers: { authorization: `Bearer ${token}`, 'content-type': binary ? 'application/octet-stream' : 'application/json' },
        body: binary ? body : JSON.stringify(body), signal: AbortSignal.timeout(30000),
      });
      const raw = await response.text();
      assert.equal(response.status, status, `${method} ${path}: ${response.status} ${raw}`);
      return raw && JSON.parse(raw);
    }, base);
  } finally {
    child.kill('SIGTERM');
    await exit;
  }
}
const grant = (read, granted) => read(`/${id}/capabilities`, 'PUT', { granted });
const version = async read => JSON.parse((await read(`/${id}/service/request`, 'POST', { method: 'GET', path: '/version' })).body).version;
let storage;
let builtinStorage;
async function checkShelf(read, base, expected) {
  const { guests } = await read();
  assert.deepEqual(guests.map(g => g.id).sort(), [...(builtins ? [shelf] : []), ...expected].sort());
  if (!builtins) return;
  const guest = guests.find(g => g.id === shelf);
  assert.equal(guest.source, 'bundled');
  assert.ok(guest.storageId);
  if (builtinStorage) {
    assert.equal(guest.storageId, builtinStorage);
    assert.deepEqual(guest.folders, [project]);
    assert.equal((await read(`/${shelf}/storage`, 'POST', { op: 'get', key: 'note' })).value, 'builtin');
  } else {
    builtinStorage = guest.storageId;
    await read(`/${shelf}/folders`, 'PUT', { folders: [project] });
    await read(`/${shelf}/storage`, 'POST', { op: 'set', key: 'note', value: 'builtin' });
  }
  const { grant: ticket } = await read(`/${shelf}/frame-grant`, 'POST');
  const asset = await fetch(`${base}/api/guest-files/${ticket}/shelf.js`);
  assert.equal(asset.status, 200);
  assert.match(await asset.text(), /Built-in shelf/);
}
async function checkPanel(read, base, release) {
  const { grant: ticket } = await read(`/${id}/frame-grant`, 'POST');
  const root = `${base}/api/guest-files/${ticket}/`;
  const frame = await fetch(`${root}index.html`);
  assert.equal(frame.status, 200);
  assert.match(await frame.text(), /src="assets\/view.js"/);
  assert.ok(frame.headers.get('content-security-policy').split(';').find(d => d.trim().startsWith('script-src '))?.includes(root));
  const js = await fetch(`${root}assets/view.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.equal(await js.text(), `document.title = '${release}';`);
  const image = await fetch(`${root}assets/pixel.png`);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), readFileSync(`${work}/assets/pixel.png`));
  assert.equal((await fetch(`${root}service.mjs`)).status, 404);
  return `${root}assets/view.js`;
}
async function checkSources() {
    const key = `${profile}/home/.ssh/id_ed25519`;
    mkdirSync(`${profile}/home/.ssh`, { mode: 0o700 });
    cpSync(`${tmp}/untrusted`, key);
    const host = `${process.env.fixture_user}@extensions.test`;
    const uri = `ssh://${host}:2222/org/quiet-panel.git`;
    const scp = `${host}:org/quiet-panel.git`;
    const https = new URL(url).origin;
    const zip = `${https}/panel.ZIP?release=1`;
    await run(async read => {
      for (const address of [uri, zip]) await read('', 'POST', { url: address }, 404);
      assert.equal(zipHits, 0);
    }, true);
    await run(async (read, base) => {
      const error = async (address, extra = {}) => (await read('', 'POST', { url: address, ...extra }, 400)).error;
      for (const address of ['git@169.254.169.254:repo', 'ssh://git@[fe80::1]/repo',
        'https://[::ffff:169.254.169.254]/panel.zip', 'https://0.0.0.0/panel.zip']) {
        assert.equal(await error(address), 'invalid-url');
      }
      assert.equal(await error(`${uri}#../main`), 'invalid-url');
      assert.equal(await error(uri), 'clone-auth-failed');
      cpSync(`${tmp}/client`, key);
      assert.equal(await error(uri, { gitIdentityId: 'missing' }), 'clone-failed');
      assert.equal(await error(`${uri}#missing`), 'clone-failed');
      git('tag', 'stable');
      const { guest } = await read('', 'POST', { url: `${uri}#stable` }, 201);
      assert.equal(guest.source, 'git');
      assert.deepEqual(guest.origin, { url: uri, ref: 'stable' });
      await checkPanel(read, base, 'first');
      await read(`/${id}`, 'DELETE', undefined, 204);
      const selected = `${profile}/home/.ssh/work key`;
      cpSync(`${tmp}/client`, selected);
      cpSync(`${tmp}/untrusted`, key);
      writeFileSync(`${profile}/git-identities.json`, JSON.stringify({ profiles: [
        { id: 'work', userName: 'Fixture', userEmail: 'fixture@example.test', sshKey: selected },
      ] }));
      const result = await read('', 'POST', { url: `${scp}#main`, gitIdentityId: 'work' }, 201);
      assert.deepEqual(result.guest.origin, { url: scp, ref: 'main' });
      git('branch', 'next');
      git('switch', '-q', 'next');
      publish('second');
      assert.equal((await read('/updates/check', 'POST', {})).updates[id], undefined);
      git('branch', '-f', 'main', 'HEAD');
      cpSync(`${tmp}/client`, key);
      writeFileSync(`${profile}/git-identities.json`, JSON.stringify({ profiles: [] }));
      assert.equal((await read(`/${id}/update`, 'POST', undefined, 400)).error, 'clone-failed');
      cpSync(`${tmp}/untrusted`, key);
      cpSync(`${tmp}/untrusted`, selected);
      const rotated = `${profile}/home/.ssh/rotated`;
      cpSync(`${tmp}/client`, rotated);
      writeFileSync(`${profile}/git-identities.json`, JSON.stringify({ profiles: [
        { id: 'work', userName: 'Fixture', userEmail: 'fixture@example.test', sshKey: rotated },
      ] }));
    });
    await run(async (read, base) => {
      assert.equal((await read('/updates/check', 'POST', {})).updates[id].version, '2.0.0');
      assert.equal((await read(`/${id}/update`, 'POST')).guest.version, '2.0.0');
      await checkPanel(read, base, 'second');
      await read(`/${id}`, 'DELETE', undefined, 204);
      for (const name of ['bad', 'large', 'private']) {
        assert.equal((await read('', 'POST', { url: `${https}/${name}.ZIP?release=1` }, 400)).error, 'extract-failed');
      }
      assert.deepEqual(releases(), []);
      const { guest } = await read('', 'POST', { url: zip }, 201);
      assert.equal(guest.source, 'zip');
      assert.equal(guest.origin, undefined);
      assert.equal(zipHits, 4);
      await read('', 'POST', { url: zip }, 409);
      await read('', 'POST', { url: zip, replace: true }, 200);
      assert.equal(releases().length, 1);
    });
    await run(async (read, base) => {
      await checkPanel(read, base, 'second');
      assert.equal((await read(`/${id}/update`, 'POST', undefined, 400)).error, 'not-git');
      const guest = (await read()).guests.find(g => g.id === id);
      assert.equal(guest.source, 'zip');
      await grant(read, guest.capabilities.requested);
      assert.equal(await version(read), '2.0.0');
      await read(`/${id}`, 'DELETE', undefined, 204);
      assert.deepEqual(releases(), []);
    });
    console.log('SSH URI tag, scp branch update after restart, key refusal, HTTPS ZIP redirect, size limit, replace, restart and service passed');
}
async function checkLifecycle() {
  await run(async (read, base) => {
    await checkShelf(read, base, []);
    assert.equal((await read('', 'POST', { url }, 201)).guest.version, '1.0.0');
    await checkShelf(read, base, [id]);
    storage = (await grant(read, ['service'])).guest.storageId;
    assert.ok(storage);
    assert.equal(await version(read), '1.0.0');
    await checkPanel(read, base, 'first');
    await read(`/${id}/storage`, 'POST', { op: 'set', key: 'note', value: 'persisted' });
    publish('second');
    assert.equal((await read('/updates/check', 'POST', {})).updates[id].version, '2.0.0');
    const file = `${profile}/mixed-native.json`;
    execFileSync('mount', ['--bind', file, file]);
    try {
      assert.equal((await read(`/${id}/update`, 'POST', undefined, 400)).error, 'swap-failed');
    } finally { execFileSync('umount', [file]); }
    assert.equal(await version(read), '1.0.0');
    assert.equal(releases().length, 1);
  });
  await run(async (read, base) => {
    assert.equal(await version(read), '1.0.0');
    const frame = await checkPanel(read, base, 'first');
    const { guest } = await read(`/${id}/update`, 'POST');
    assert.equal(guest.version, '2.0.0');
    assert.deepEqual(guest.capabilities.granted, []);
    assert.equal((await fetch(frame)).status, 403);
    await checkPanel(read, base, 'second');
    await checkShelf(read, base, [id]);
    await read(`/${id}/capabilities`, 'PUT', { granted: ['service'] }, 400);
    await read(`/${id}/service/request`, 'POST', { method: 'GET', path: '/version' }, 400);
    assert.equal((await grant(read, guest.capabilities.requested)).guest.storageId, storage);
    assert.equal((await read(`/${id}/storage`, 'POST', { op: 'get', key: 'note' })).value, 'persisted');
    assert.equal(await version(read), '2.0.0');
    assert.equal(releases().length, 1);
  });
  await run(read => read('', 'POST', { url }, 404), true);
  await run(async (read, base) => {
    assert.equal(await version(read), '2.0.0');
    await checkPanel(read, base, 'second');
    await read(`/${id}`, 'DELETE', undefined, 204);
    await checkShelf(read, base, []);
    assert.deepEqual(releases(), []);
    const archive = git('archive', '--format=zip', '--prefix=panel/', 'HEAD');
    await read('/upload', 'POST', archive.subarray(0, -1), 400);
    assert.equal((await read('/upload', 'POST', archive, 201)).guest.source, 'zip');
    await read('/upload', 'POST', archive, 409);
    assert.equal(releases().length, 1);
  });
  await run(async (read, base) => {
    const guest = (await read()).guests.find(g => g.id === id);
    assert.equal(guest.source, 'zip');
    await checkPanel(read, base, 'second');
    await grant(read, guest.capabilities.requested);
    assert.equal(await version(read), '2.0.0');
    await read(`/${id}`, 'DELETE', undefined, 204);
    assert.deepEqual(releases(), []);
    await checkShelf(read, base, []);
  });
  await run(async (read, base) => {
    await checkShelf(read, base, []);
    const path = `${tmp}/local`;
    panel(path, 'first');
    const manifest = readFileSync(`${path}/package.json`, 'utf8');
    writeFileSync(`${path}/package.json`, manifest.replaceAll(id, shelf));
    assert.equal((await read('', 'POST', { path }, 400)).error, 'reserved-id');
    writeFileSync(`${path}/package.json`, manifest);
    assert.equal((await read('', 'POST', { path }, 201)).guest.path, path);
    await grant(read, ['service']);
    panel(path, 'second');
    const script = await checkPanel(read, base, 'first');
    writeFileSync(`${profile}/${releases()[0]}/assets/view.js`, 'document.title = "changed";');
    assert.equal((await fetch(script)).status, 404);
    assert.equal(await version(read), '1.0.0');
    await read(`/${id}`, 'DELETE', undefined, 204);
    assert.deepEqual(releases(), []);
    await checkShelf(read, base, []);
  });
  console.log(`Panel script, PNG, ticket retirement and restart passed; built-in coexistence: ${builtins}`);
  console.log('Private HTTPS Git, failed swap, restart, updated service, new approval, storage, enterprise refusal, removal, ZIP and immutable path installation passed');
}
try {
  if (sources) await checkSources();
  else await checkLifecycle();
} finally {
  remote.close();
}
