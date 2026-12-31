// Run in a private Wine prefix and loopback-only network namespace.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {createInterface} from 'node:readline';

const [server, wine] = process.argv.slice(2).map(p => resolve(p));
const drive = process.env.WINEPREFIX + '/drive_c';
const home = mkdtempSync(drive + '/Clone ');
const root = home + '/project';
const win = path => 'C:' + path.slice(drive.length);
const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, {
  cwd, encoding: 'utf8', env: {HOME: home, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1'},
}).trim();
const requests = [];
let cutTransfer = false;
const peer = createServer(async (req, res) => {
  assert.equal(req.headers.authorization, undefined);
  const {pathname, search} = new URL(req.url, 'http://localhost');
  requests.push(pathname);
  const input = [];
  for await (const chunk of req) input.push(chunk);
  const body = Buffer.concat(input);
  const data = execFileSync('/usr/bin/git', ['http-backend'], {input: body, env: {
    HOME: home, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_PROJECT_ROOT: root,
    GIT_HTTP_EXPORT_ALL: '1', REQUEST_METHOD: req.method, PATH_INFO: pathname, QUERY_STRING: search.slice(1),
    CONTENT_TYPE: req.headers['content-type'] ?? '', CONTENT_LENGTH: String(body.length),
  }});
  const split = data.indexOf('\r\n\r\n');
  assert.ok(split > 0);
  for (const header of data.subarray(0, split).toString().split('\r\n')) {
    const [key, value] = header.split(': ');
    if (key === 'Status') res.statusCode = parseInt(value, 10);
    else res.setHeader(key, value);
  }
  if (cutTransfer && pathname.endsWith('/git-upload-pack')) {
    cutTransfer = false;
    res.end(data.subarray(split + 4, split + 12));
  } else res.end(data.subarray(split + 4));
});
let child;
try {
  for (const dir of ['Temp', 'Local', 'Roaming', 'project', '.config/openchamber']) mkdirSync(`${home}/${dir}`, {recursive:true});
  const seed = root + '/seed';
  git(root, 'init', '-q', '-b', 'trunk', seed);
  const commit = () => {
    git(seed, 'add', '.');
    git(seed, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture');
    return git(seed, 'rev-parse', 'HEAD');
  };
  writeFileSync(seed + '/note', 'private fixture');
  const head = commit();
  writeFileSync(home + '/.config/openchamber/git-identities.json', JSON.stringify({
    profiles:[{id:'work', userName:'Work', userEmail:'work@example.invalid'}],
  }));
  git(root, 'clone', '-q', '--bare', seed, 'app.git');
  git(root + '/app.git', 'gc', '--quiet');
  peer.listen(0, '127.0.0.1');
  await once(peer, 'listening');
  const origin = `http://127.0.0.1:${peer.address().port}`;
  const remote = origin + '/app.git';
  const secret = randomBytes(32).toString('hex');
  child = spawn(wine, [server, '--port', '0'], {cwd: root, stdio: ['ignore', 'ignore', 'pipe'], env: {
    ...process.env, USERPROFILE: win(home), TEMP: win(home+'/Temp'), TMP: win(home+'/Temp'),
    LOCALAPPDATA: win(home+'/Local'), APPDATA: win(home+'/Roaming'), OPENCHAMBER_LOCAL_DIRECTORY: win(root),
    OPENCHAMBER_DATA_DIR: win(home+'/.config/openchamber'), OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_TOKEN: secret,
  }});
  const lines = createInterface({input: child.stderr});
  const url = await new Promise((ok, fail) => {
    lines.on('line', line => {
      const listening = line.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)/);
      if (listening) ok(listening[1]);
      else if (!line.includes(secret)) console.error(line.slice(0, 180));
    });
    child.once('exit', () => fail(Error('server exited before listening')));
  });
  const clone = async (remoteUrl, destinationPath, status, extra = {}) => {
    const response = await fetch(url + '/api/fs/clone', {
      method:'POST', headers:{authorization:`Bearer ${secret}`, 'content-type':'application/json'},
      body: JSON.stringify({remoteUrl, destinationPath, unverifiedConfirmed:true, ...extra}),
      signal: AbortSignal.timeout(20000),
    });
    const reply = await response.json();
    console.log(destinationPath, response.status, reply.error ?? 'OK');
    assert.equal(response.status, status);
    assert.deepEqual(readdirSync(root).filter(name => name.startsWith('.oc-clone-')), []);
    return reply;
  };
  const verify = (name, reply, source, rev = head) => {
    const path = `${root}/${name}`;
    assert.equal(reply.path, win(path));
    assert.equal(git(path, 'rev-parse', 'HEAD'), rev);
    assert.equal(git(path, 'remote', 'get-url', 'origin'), source);
    assert.equal(readFileSync(path + '/note', 'utf8'), 'private fixture');
    assert.equal(git(path, 'status', '--porcelain'), '');
    assert.equal(reply.success, rev === head);
  };
  const dir = win(root);
  await clone(remote, dir, 409, {unverifiedConfirmed:false});
  await clone('http://example.invalid/app.git', dir, 400);
  await clone('https://user:password@example.invalid/app', dir, 400);
  await clone(remote, dir + '/.GiT/work', 403);
  await clone(remote, dir + '/../outside', 403);
  await clone(win(home), dir + '/denied', 403);
  await clone(remote, dir, 400, {gitIdentityId:'missing'});
  assert.equal(requests.length, 0);
  await clone(origin + '/missing.git', dir, 500);
  assert.ok(!existsSync(root + '/missing'));
  writeFileSync(root + '/kept', 'existing');
  cutTransfer = true;
  await clone(remote, dir + '/interrupted', 500);
  assert.equal(cutTransfer, false);
  assert.ok(!existsSync(root + '/interrupted'));
  assert.equal(readFileSync(root + '/kept', 'utf8'), 'existing');
  verify('app', await clone(remote, dir, 200), remote);
  assert.ok(requests.includes('/app.git/git-upload-pack'));
  await clone(remote, dir, 409);
  verify('local', await clone(win(seed).replaceAll('/', '\\'), dir + '/local', 200, {gitIdentityId:'work'}), win(seed));
  assert.equal(git(root + '/local', 'config', '--local', 'user.name'), 'Work');
  assert.equal(git(root + '/local', 'config', '--local', 'user.email'), 'work@example.invalid');
  verify('packed', await clone('file:///' + dir + '/app.git', dir + '/packed', 200), dir + '/app.git');
  await clone(win(seed), dir + '/kept', 409);
  assert.equal(readFileSync(root + '/kept', 'utf8'), 'existing');
  mkdirSync(root + '/bad');
  await clone(dir + '/bad', dir + '/copy', 500);
  writeFileSync(root + '/bad/.git', 'gitdir: ../seed/.git');
  await clone(dir + '/bad', dir + '/copy', 403);
  assert.ok(!existsSync(root + '/copy'));
  const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'a'.repeat(64)}\nsize 12\n`;
  writeFileSync(seed + '/asset', pointer);
  const rev = commit();
  const partial = await clone(win(seed), dir + '/partial', 200);
  verify('partial', partial, win(seed), rev);
  assert.equal(partial.setupRequired, true);
  assert.equal(partial.state, 'partial');
  assert.match(partial.operationId, /^git_network_local_clone_/);
  assert.equal(readFileSync(root + '/partial/asset', 'utf8'), pointer);
  await clone(win(seed), dir + '/partial', 409);
  assert.equal(readFileSync(root + '/kept', 'utf8'), 'existing');
  assert.equal(git(root + '/app', 'rev-parse', 'HEAD'), head);
  console.log('PASS Windows clone', head, rev);
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await once(child, 'exit');
  }
  peer.close();
  rmSync(home, {recursive:true, force:true});
}
