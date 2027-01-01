// Every everyday Git request against a Windows server whose only Git is in PATH.
// node check-git.mjs <server.exe> <folder with git.exe> [wine]
// On Linux it needs a private Wine prefix and loopback-only network namespace.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {delimiter, join, resolve} from 'node:path';
import {createInterface} from 'node:readline';

const native = process.platform === 'win32';
const server = resolve(process.argv[2]);
const tools = process.argv[3];
const wine = process.argv[4];
const drive = native ? '' : process.env.WINEPREFIX + '/drive_c';
const win = path => native ? path.replaceAll('\\', '/') : 'C:' + path.slice(drive.length);
const home = mkdtempSync(native ? join(tmpdir(), 'Git ') : drive + '/Git ');
const program = native ? join(tools, 'git.exe') : '/usr/bin/git';
const clean = {HOME: home, GIT_CONFIG_NOSYSTEM: '1', PATH: process.env.PATH, ...(native ? {SystemRoot: process.env.SystemRoot} : {})};
const git = (cwd, ...args) => execFileSync(program, args, {cwd, encoding: 'utf8', env: clean}).trim();
const served = `${home}/served`;
const peer = createServer(async (req, res) => {
  const {pathname, search} = new URL(req.url, 'http://localhost');
  const input = [];
  for await (const chunk of req) input.push(chunk);
  const body = Buffer.concat(input);
  const data = execFileSync(program, ['http-backend'], {input: body, env: {...clean,
    GIT_PROJECT_ROOT: served, GIT_HTTP_EXPORT_ALL: '1', REQUEST_METHOD: req.method, PATH_INFO: pathname,
    QUERY_STRING: search.slice(1), CONTENT_TYPE: req.headers['content-type'] ?? '', CONTENT_LENGTH: String(body.length),
    ...(req.headers['content-encoding'] ? {HTTP_CONTENT_ENCODING: req.headers['content-encoding']} : {})}});
  const split = data.indexOf('\r\n\r\n');
  for (const header of data.subarray(0, split).toString().split('\r\n')) {
    const [key, value] = header.split(': ');
    if (key === 'Status') res.statusCode = parseInt(value, 10);
    else res.setHeader(key, value);
  }
  res.end(data.subarray(split + 4));
});
let child, failed = 0;
try {
  const root = `${home}/Мій код`;
  for (const dir of ['Temp', 'Local', 'Roaming', 'served']) mkdirSync(`${home}/${dir}`, {recursive: true});
  mkdirSync(root);
  writeFileSync(`${home}/.gitconfig`, '[user]\n\tname = Test\n\temail = test@example.invalid\n[core]\n\tautocrlf = false\n');
  peer.listen(0, '127.0.0.1');
  await once(peer, 'listening');
  const made = ['plain', 'Test Київ', 'shared'].map((name, index) => {
    const at = `${root}/${name}`, remote = `r${index}`;
    git(root, 'init', '-q', '-b', 'main', at);
    writeFileSync(`${at}/файл один.txt`, 'one\n');
    writeFileSync(`${at}/other`, 'same\n');
    git(at, 'add', '.');
    git(at, 'commit', '-qm', 'first');
    git(served, 'clone', '-q', '--bare', at, `${remote}.git`);
    git(`${served}/${remote}.git`, 'config', 'http.receivepack', 'true');
    git(at, 'remote', 'add', 'origin', `http://127.0.0.1:${peer.address().port}/${remote}.git`);
    // Folders made under C:\\ let every account of the computer write.
    if (name === 'shared') {
      if (native) execFileSync('icacls', [at, '/grant', '*S-1-5-11:(OI)(CI)M', '/T', '/Q']);
      else for (const path of ['', '/.git', '/.git/config', '/.git/HEAD']) chmodSync(at + path, 0o777);
    }
    return {at, bare: `${served}/${remote}.git`, remote: `http://127.0.0.1:${peer.address().port}/${remote}.git`};
  });
  const secret = randomBytes(32).toString('hex');
  const folder = native ? tools : (tools.startsWith(drive) ? win(tools) : 'Z:' + tools).replaceAll('/', '\\');
  const command = native ? [server, ['--port', '0']] : [wine, [server, '--port', '0']];
  child = spawn(...command, {cwd: root, stdio: ['ignore', 'ignore', 'pipe'], env: {
    ...process.env, ...(native ? {PATH: `${folder}${delimiter}${process.env.PATH}`} : {WINEPATH: folder}),
    USERPROFILE: win(home).replaceAll('/', '\\'), TEMP: win(home + '/Temp'), TMP: win(home + '/Temp'),
    LOCALAPPDATA: win(home + '/Local'), APPDATA: win(home + '/Roaming'),
    OPENCHAMBER_DATA_DIR: win(home + '/.config/openchamber'), OPENCHAMBER_LOCAL_TOKEN: secret, OPENCHAMBER_LOCAL_GIT_WRITES: '1', OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_DIRECTORY: win(root), OPENCODE_SKIP_START: 'true',
  }});
  const url = await new Promise((ok, fail) => {
    createInterface({input: child.stderr}).on('line', line => {
      const listening = line.match(/Listening on (http:\/\/[\d.a-z]+:\d+)/);
      if (listening) ok(listening[1]);
      else if (!line.includes(secret) && !line.includes('winediag')) console.error(line.slice(0, 200));
    });
    child.once('exit', () => fail(Error('server exited before listening')));
  });
  const ask = async (method, path, query, body) => {
    const response = await fetch(`${url}${path}${query ? '?' + new URLSearchParams(query) : ''}`, {method,
      headers: {authorization: `Bearer ${secret}`, 'content-type': 'application/json'},
      ...(body ? {body: JSON.stringify(body)} : {}), signal: AbortSignal.timeout(60000)});
    const text = await response.text();
    try { return [response.status, JSON.parse(text)]; } catch { return [response.status, text]; }
  };
  const check = async (name, run) => {
    try { await run(); console.log('ok', name); } catch (error) { failed++; console.log('FAIL', name, String(error.message).split('\n').slice(0, 12).join(' ').slice(0, 700)); }
  };
  const fine = ([status, body]) => { assert.equal(status, 200, `${status} ${JSON.stringify(body)}`); return body; };
  for (const {at, bare, remote} of made) for (const spelled of ['slash', 'back']) {
    const directory = spelled === 'back' ? win(at).replaceAll('/', '\\') : win(at);
    const label = `${at.slice(root.length + 1)} ${spelled}:`;
    const file = 'файл один.txt';
    const q = {directory};
    const head = () => git(at, 'rev-parse', 'HEAD');
    writeFileSync(`${at}/${file}`, `${spelled}\n`);
    await check(`${label} status`, async () => {
      const body = fine(await ask('GET', '/api/git/status', q));
      assert.equal(body.current, 'main');
      assert.equal(body.headCommit, head());
      assert.deepEqual(body.files.map(f => f.path), [file]);
    });
    await check(`${label} branches`, async () => assert.equal(fine(await ask('GET', '/api/git/branches', q)).current, 'main'));
    await check(`${label} log`, async () => assert.equal(fine(await ask('GET', '/api/git/log', q)).all[0].hash, head()));
    await check(`${label} diff`, async () => assert.match(fine(await ask('GET', '/api/git/diff', {...q, path: file})).diff, new RegExp(`\\+${spelled}`)));
    await check(`${label} stage`, async () => {
      fine(await ask('POST', '/api/git/stage', q, {paths: [file]}));
      assert.match(git(at, 'diff', '--cached'), new RegExp(`\\+${spelled}`));
    });
    await check(`${label} stash`, async () => {
      assert.equal(fine(await ask('POST', '/api/git/stash', q, {message: 'fixture'})).created, true);
      assert.equal(git(at, 'status', '--porcelain'), '');
    });
    writeFileSync(`${at}/${file}`, 'discard\n');
    await check(`${label} revert`, async () => {
      fine(await ask('POST', '/api/git/revert', q, {path: file}));
      assert.equal(git(at, 'status', '--porcelain'), '');
    });
    writeFileSync(`${at}/${file}`, `second ${spelled}\n`);
    await check(`${label} commit`, async () => {
      const body = fine(await ask('POST', '/api/git/commit', q, {message: `second ${spelled}`, files: [file]}));
      assert.equal(body.commit, head());
      assert.equal(git(at, 'log', '-1', '--format=%s %an'), `second ${spelled} Test`);
    });
    for (const operation of ['fetch', 'pull', 'push']) await check(`${label} ${operation}`, async () => {
      if (operation !== 'push') {
        // Somebody else's commit arrives on a branch of its own.
        const other = git(at, 'commit-tree', '-m', operation, 'HEAD^{tree}', '-p', 'HEAD');
        git(at, 'push', '-q', bare, `+${other}:refs/heads/main`);
      }
      const context = fine(await ask('GET', '/api/source-control/repository-context', q));
      const binding = fine(await ask('GET', '/api/source-control/binding', q));
      const planned = await ask('POST', '/api/git/network-operations', undefined, {operation, directory,
        repositoryId: context.repositoryId, bindingRevision: binding.binding?.revision ?? 0, configRevision: context.configRevision,
        remote: {name: 'origin', endpoint: context.remotes[0][operation === 'push' ? 'push' : 'fetch']}, transportMode: 'system',
        sourceRef: 'refs/heads/main', destinationRef: operation === 'fetch' ? 'refs/remotes/origin/main' : 'refs/heads/main'});
      assert.equal(planned[0], 201, JSON.stringify(planned[1]));
      const id = planned[1].operationId;
      let done = fine(await ask('POST', `/api/git/network-operations/${id}/execute`, undefined, {}));
      for (let i = 0; i < 100 && !done.result; i++) {
        await new Promise(ok => setTimeout(ok, 200));
        done = fine(await ask('GET', `/api/git/network-operations/${id}`));
      }
      assert.equal(done.result?.state, 'succeeded', JSON.stringify(done.result));
      const there = git(bare, 'rev-parse', 'main');
      assert.equal(git(at, 'rev-parse', operation === 'fetch' ? 'origin/main' : 'HEAD'), there);
    });
    await check(`${label} worktree`, async () => {
      const name = `topic-${spelled}`;
      const made = fine(await ask('POST', '/api/git/worktrees', q, {branchName: name, worktreeName: name}));
      const path = native ? made.path : drive + made.path.replaceAll('\\', '/').slice(2);
      assert.ok(existsSync(`${path}/.git`), made.path);
      for (let i = 0; i < 100 && !existsSync(`${path}/other`); i++) await new Promise(ok => setTimeout(ok, 200));
      assert.equal(readFileSync(`${path}/other`, 'utf8'), 'same\n');
      const listed = fine(await ask('GET', '/api/git/worktrees', q));
      assert.ok(JSON.stringify(listed).includes(name));
      const inner = fine(await ask('GET', '/api/git/status', {directory: made.path}));
      assert.equal(inner.current, name);
    });
    await check(`${label} clone`, async () => {
      const to = `${root}/нова копія ${at.length} ${spelled}`;
      assert.deepEqual(fine(await ask('POST', '/api/fs/clone', undefined, {remoteUrl: remote,
        destinationPath: spelled === 'back' ? win(to).replaceAll('/', '\\') : win(to), unverifiedConfirmed: true})),
        {success: true, path: win(to).replaceAll('/', '\\'), output: ''});
      assert.equal(readFileSync(`${to}/other`, 'utf8'), 'same\n');
    });
  }
  console.log(failed ? `FAILED ${failed}` : 'PASS Windows Git', readdirSync(root).length);
} finally {
  if (child && child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await once(child, 'exit'); }
  peer.closeAllConnections?.();
  peer.close();
  rmSync(home, {recursive: true, force: true, maxRetries: 5});
}
process.exitCode = failed ? 1 : 0;
