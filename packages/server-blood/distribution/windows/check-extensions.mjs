// Extensions on Windows, with a profile the previous server left behind.
// node check-extensions.mjs <openchamber-server.exe> <folder with git.exe> [wine]
// WINE_POWERSHELL names a folder whose powershell.exe does DPAPI, since Wine has none.
// On Linux it needs a private Wine prefix and loopback-only network namespace.
import assert from 'node:assert/strict';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {delimiter, join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {crc32} from 'node:zlib';

const native = process.platform === 'win32';
const server = resolve(process.argv[2]);
const tools = process.argv[3];
const wine = process.argv[4];
const drive = native ? '' : process.env.WINEPREFIX + '/drive_c';
const win = path => (native ? path : 'C:' + path.slice(drive.length)).replaceAll('/', '\\');
const seen = path => path.startsWith(drive) ? win(path) : `Z:${path}`.replaceAll('/', '\\');
const home = mkdtempSync(native ? join(realpathSync.native(tmpdir()), 'Ext ') : drive + '/Ext ').replaceAll('\\', '/');
const program = native ? join(tools, 'git.exe') : '/usr/bin/git';
const clean = {HOME: home, GIT_CONFIG_NOSYSTEM: '1', PATH: process.env.PATH, ...(native ? {SystemRoot: process.env.SystemRoot} : {})};
const git = (cwd, ...args) => execFileSync(program, args, {cwd, encoding: 'utf8', env: clean}).trim();

const packageOf = (id, version) => ({
  'package.json': JSON.stringify({name: `@acme/${id}`, version, type: 'module', openchamber: {apiVersion: 1, contributes: {
    panel: {id, name: `Name ${id}`, icon: 'plug', entry: 'ui/index.html'}, service: {entry: 'service/main.mjs', runtime: 'host'}, skills: 'skills',
    opencodePlugin: {entry: 'plugin', options: [{id: 'apiKey', label: 'Key', type: 'string', secret: true}, {id: 'tone', label: 'Tone', type: 'string'}]},
    capabilities: ['files']}}}, null, 2),
  'ui/index.html': '<!doctype html><html><body><script src="main.js"></script></body></html>',
  'ui/main.js': 'void 0;',
  'skills/hello/SKILL.md': '---\nname: hello\ndescription: Hello\n---\nHi\n',
  'plugin/package.json': '{"name":"p","version":"1.0.0","exports":{"./server":"./index.js"}}',
  'plugin/index.js': `import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
export default {id: '${id}', setup: async ctx => {
  writeFileSync(process.env.OPENCHAMBER_PLUGIN_SECRETS_DIR + '/seen-${id}', createHash('sha256').update(String(ctx.options?.apiKey)).digest('hex')); }};`,
  'service/main.mjs': `import http from 'node:http';
http.createServer((req, res) => { res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({version: '${version}', cwd: process.cwd(), entry: process.argv[1], data: process.env.OPENCHAMBER_SERVICE_DATA_DIR})); })
  .listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');`,
});
const put = (at, files) => { for (const [name, text] of Object.entries(files)) { mkdirSync(`${at}/${name}`.replace(/\/[^/]*$/, ''), {recursive: true}); writeFileSync(`${at}/${name}`, text); } };
const zip = files => {
  const parts = [], index = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), file = Buffer.from(name), head = Buffer.alloc(30), row = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(file.length, 26);
    row.writeUInt32LE(0x02014b50, 0); head.copy(row, 6, 4, 30); row.writeUInt32LE(at, 42);
    parts.push(head, file, data); index.push(row, file); at += 30 + file.length + data.length;
  }
  const end = Buffer.alloc(22), size = index.reduce((sum, part) => sum + part.length, 0);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(index.length / 2, 8); end.writeUInt16LE(index.length / 2, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...index, end]);
};

// Git's own protocol over http, reached through a name the server lets extensions come from.
const peer = createServer(async (req, res) => {
  const {pathname, search} = new URL(req.url, 'http://localhost');
  const input = [];
  for await (const chunk of req) input.push(chunk);
  const body = Buffer.concat(input);
  const data = execFileSync(program, ['http-backend'], {input: body, env: {...clean, GIT_PROJECT_ROOT: `${home}/served`, GIT_HTTP_EXPORT_ALL: '1',
    REQUEST_METHOD: req.method, PATH_INFO: pathname, QUERY_STRING: search.slice(1), CONTENT_TYPE: req.headers['content-type'] ?? '',
    CONTENT_LENGTH: String(body.length), ...(req.headers['git-protocol'] ? {GIT_PROTOCOL: req.headers['git-protocol']} : {}),
    ...(req.headers['content-encoding'] ? {HTTP_CONTENT_ENCODING: req.headers['content-encoding']} : {})}});
  const split = data.indexOf('\r\n\r\n');
  for (const header of data.subarray(0, split).toString().split('\r\n')) {
    const [key, value] = header.split(': ');
    if (key === 'Status') res.statusCode = parseInt(value, 10); else res.setHeader(key, value);
  }
  res.end(data.subarray(split + 4));
});
let child, url, failed = 0;
const secret = randomBytes(32).toString('hex');
const profile = `${home}/.config/openchamber`;
const stop = async () => { if (child && child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await once(child, 'exit'); } };
const start = async () => {
  const folder = native ? tools : seen(tools);
  const command = native ? [server, ['--port', '0']] : [wine, [server, '--port', '0']];
  child = spawn(...command, {cwd: `${home}/work`, stdio: ['ignore', 'ignore', 'pipe'], env: {
    ...process.env, ...(native ? {HOME: undefined, PATH: `${folder}${delimiter}${process.env.PATH}`} : {WINEPATH: [folder, ...(process.env.WINE_POWERSHELL ? [seen(process.env.WINE_POWERSHELL)] : [])].join(';')}),
    USERPROFILE: win(home), TEMP: win(`${home}/Temp`), TMP: win(`${home}/Temp`), LOCALAPPDATA: win(`${home}/Local`), APPDATA: win(`${home}/Roaming`),
    GIT_CONFIG_GLOBAL: win(`${home}/.gitconfig`), OPENCHAMBER_LOCAL_DIRECTORY: win(`${home}/work`).replaceAll('\\', '/'), OPENCHAMBER_DATA_DIR: win(profile),
    OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_TOKEN: secret}});
  url = await new Promise((ok, fail) => {
    createInterface({input: child.stderr}).on('line', line => {
      const listening = line.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)/);
      if (listening) ok(listening[1]);
      else if (!line.includes(secret) && !line.includes('winediag')) console.error(line.slice(0, 200));
    });
    child.once('exit', () => fail(Error('server exited before listening')));
  });
};
const ask = async (method, path, body, type = 'application/json') => {
  const response = await fetch(url + path, {method, headers: {authorization: `Bearer ${secret}`, 'content-type': type},
    ...(body ? {body: Buffer.isBuffer(body) ? body : JSON.stringify(body)} : {}), signal: AbortSignal.timeout(60000)});
  const text = await response.text();
  try { return [response.status, JSON.parse(text)]; } catch { return [response.status, text]; }
};
const check = async (name, run) => {
  try { await run(); console.log('ok', name); } catch (error) { failed++; console.log('FAIL', name, String(error.message).split('\n').slice(0, 14).join(' ').slice(0, 900)); }
};
const good = ([status, body], wanted = 200) => { assert.equal(status, wanted, `${status} ${JSON.stringify(body).slice(0, 500)}`); return body; };
const listed = async () => Object.fromEntries(good(await ask('GET', '/api/guests')).guests.map(row => [row.id, row]));
const saved = () => JSON.parse(readFileSync(`${profile}/extensions.json`, 'utf8'));
const copies = id => win(`${profile}/extensions/${id}`);
const hash = text => createHash('sha256').update(text).digest('hex');
const vault = `${profile}/plugin-secrets-vault`;
const sealed = () => existsSync(vault) ? readdirSync(vault).filter(name => name.endsWith('.sealed')).length : 0;
const installation = '11111111-2222-4333-8444-555555555555';
// The key the previous server kept for the extension of its profile.
const oldKey = text => {
  const script = `$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.Security; $raw = [Console]::In.ReadToEnd().Trim(); $out = [System.Security.Cryptography.ProtectedData]::Protect([Convert]::FromBase64String($raw), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($out))`;
  const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script];
  const ran = spawnSync(...(native ? ['powershell.exe', args] : [wine, [`${process.env.WINE_POWERSHELL}/powershell.exe`, ...args]]), {input: Buffer.from(text).toString('base64'), encoding: 'utf8'});
  assert.equal(ran.status, 0, ran.stderr);
  const account = `${hash(win(profile)).slice(0, 24)}:before:${hash(`${installation}:old-version`).slice(0, 40)}:apiKey`;
  mkdirSync(vault, {recursive: true});
  writeFileSync(`${vault}/${hash(account)}.sealed`, ran.stdout.trim());
  writeFileSync(`${profile}/guest-plugin-options.json`, JSON.stringify({guests: {before: {tone: 'old'}}, secrets: {before: {installationId: installation, fields: {apiKey: 'old-version'}}}}, null, 2));
};
// What the plugin itself, inside OpenCode, got as its key.
const pluginGot = async (id, key) => {
  const file = `${profile}/seen-${id}`, end = Date.now() + 60000;
  for (;;) {
    await ask('GET', `/api/provider?directory=${encodeURIComponent(win(`${home}/work`).replaceAll('\\', '/'))}`).catch(() => {});
    const now = existsSync(file) ? readFileSync(file, 'utf8') : 'nothing';
    if (now === hash(key)) return;
    assert.ok(Date.now() < end, `the plugin got ${now === hash('undefined') ? 'no key' : now === 'nothing' ? 'not started' : 'another key'}`);
    await new Promise(done => setTimeout(done, 1000));
  }
};
const works = async (id, root, version) => {
  good(await ask('PUT', `/api/guests/${id}/capabilities`, {granted: ['files', 'opencodePlugin', 'service', 'skills']}));
  const said = good(await ask('POST', `/api/guests/${id}/service/request`, {method: 'GET', path: '/state'}));
  assert.deepEqual(typeof said.body === 'string' ? JSON.parse(said.body) : said.body ?? said, {version, cwd: root, entry: `${root}\\service\\main.mjs`, data: win(`${profile}/guest-data/${id}`)});
};
try {
  for (const dir of ['Temp', 'Local', 'Roaming', 'work', 'served', '.config/openchamber/extensions']) mkdirSync(`${home}/${dir}`, {recursive: true});
  // What the previous server wrote: native paths.
  put(`${profile}/extensions/before`, packageOf('before', '1.0.0'));
  writeFileSync(`${profile}/extensions.json`, JSON.stringify({paths: [copies('before')], installedIds: {[copies('before')]: 'before'}, sources: {[copies('before')]: 'zip'},
    guestFolders: {before: [win(`${home}/work`)]}, storageIds: {before: installation}}, null, 2));
  const keys = native || process.env.WINE_POWERSHELL;
  if (keys) oldKey('sk-old-example');
  put(`${home}/my tools/folder`, packageOf('folder', '1.0.0'));
  put(`${home}/seed`, packageOf('cloned', '1.0.0'));
  git(`${home}/seed`, 'init', '-q', '-b', 'main');
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.invalid'], ['core.autocrlf', 'false']]) git(`${home}/seed`, 'config', key, value);
  git(`${home}/seed`, 'add', '.');
  git(`${home}/seed`, 'commit', '-qm', 'one');
  git(home, 'clone', '-q', '--bare', 'seed', 'served/ext.git');
  git(`${home}/served/ext.git`, 'config', 'uploadpack.allowFilter', 'true');
  peer.listen(0, '127.0.0.1');
  await once(peer, 'listening');
  writeFileSync(`${home}/.gitconfig`, `[core]\n\tautocrlf = false\n[url "http://127.0.0.1:${peer.address().port}/"]\n\tinsteadOf = https://git.example.com/\n`);
  await start();

  await check('an extension of the previous server is still there', async () => {
    const row = (await listed()).before;
    assert.equal(row?.path, copies('before'));
    assert.deepEqual(row.folders, [win(`${home}/work`)]);
    await works('before', copies('before'), '1.0.0');
  });
  await check('archive', async () => {
    const row = good(await ask('POST', '/api/guests/upload', zip(packageOf('packed', '1.0.0')), 'application/octet-stream'), 201);
    assert.equal(row.guest?.path ?? row.path, copies('packed'));
    assert.ok(saved().paths.includes(copies('packed')) && saved().sources[copies('packed')] === 'zip');
    await works('packed', copies('packed'), '1.0.0');
  });
  await check('folder', async () => {
    const at = win(`${home}/my tools/folder`);
    good(await ask('POST', '/api/guests', {path: at}), 201);
    assert.ok(saved().paths.includes(at));
    await works('folder', at, '1.0.0');
  });
  await check('git, update', async () => {
    good(await ask('POST', '/api/guests', {url: 'https://git.example.com/ext.git'}), 201);
    await works('cloned', copies('cloned'), '1.0.0');
    writeFileSync(`${home}/seed/package.json`, packageOf('cloned', '1.1.0')['package.json']);
    writeFileSync(`${home}/seed/service/main.mjs`, packageOf('cloned', '1.1.0')['service/main.mjs']);
    git(`${home}/seed`, 'commit', '-qam', 'two');
    git(`${home}/seed`, 'push', '-q', `${home}/served/ext.git`, 'main');
    assert.equal(good(await ask('POST', '/api/guests/updates/check', {force: true})).updates?.cloned?.version, '1.1.0');
    good(await ask('POST', '/api/guests/cloned/update'));
    assert.equal((await listed()).cloned.version, '1.1.0');
    assert.deepEqual(readdirSync(`${profile}/extensions`).filter(name => name.startsWith('.')), []);
    await works('cloned', copies('cloned'), '1.1.0');
  });
  await check('pages', async () => {
    const grant = good(await ask('POST', '/api/guests/packed/frame-grant', {}));
    assert.ok(JSON.stringify(grant).length > 2);
    const page = await fetch(`${url}/api/guest-files/${grant.grant}/ui/index.html`);
    assert.equal(page.status, 200, await page.text());
  });
  const plugin = id => `/api/guests/${id}/opencode-plugin/options`;
  await check('options without a key', async () => {
    assert.equal(good(await ask('PUT', plugin('packed'), {options: {tone: 'x'}})).options.tone, 'x');
  });
  if (keys) await check('the key of the previous server', async () => {
    const row = good(await ask('GET', plugin('before')));
    assert.deepEqual([row.secretsSet, row.secretStorage, row.options.tone], [['apiKey'], 'system', 'old']);
    await pluginGot('before', 'sk-old-example');
    assert.deepEqual(good(await ask('PUT', plugin('before'), {unset: ['apiKey']})).secretsSet, []);
    assert.equal(sealed(), 0);
  });
  if (keys) await check('a new key', async () => {
    assert.deepEqual(good(await ask('PUT', plugin('packed'), {options: {apiKey: 'sk-example'}})).secretsSet, ['apiKey']);
    assert.equal(sealed(), 1);
    await pluginGot('packed', 'sk-example');
    for (const name of readdirSync(profile, {recursive: true})) { let text = ''; try { text = readFileSync(`${profile}/${name}`, 'utf8'); } catch { continue; } assert.ok(!text.includes('sk-example') && !text.includes('sk-old'), `plain key in ${name}`); }
  });
  await check('disable, enable', async () => {
    good(await ask('PUT', '/api/guests/folder/enabled', {enabled: false}));
    assert.equal((await listed()).folder.enabled, false);
    good(await ask('PUT', '/api/guests/folder/enabled', {enabled: true}));
    await works('folder', win(`${home}/my tools/folder`), '1.0.0');
  });
  await check('restart', async () => {
    await stop();
    await start();
    assert.deepEqual(Object.keys(await listed()).sort(), ['before', 'cloned', 'folder', 'packed']);
    await works('packed', copies('packed'), '1.0.0');
    if (keys) assert.deepEqual(good(await ask('GET', plugin('packed'))).secretsSet, ['apiKey']);
  });
  await check('removal', async () => {
    for (const id of ['before', 'cloned', 'folder', 'packed']) { const [status, body] = await ask('DELETE', `/api/guests/${id}`); assert.ok(status < 300, `${id} ${status} ${JSON.stringify(body)}`); }
    assert.equal(sealed(), 0);
    assert.deepEqual(saved().paths, []);
    assert.deepEqual(readdirSync(`${profile}/extensions`), []);
    assert.ok(existsSync(`${home}/my tools/folder/package.json`));
  });
  console.log(failed ? `FAILED ${failed}` : 'PASS Windows extensions');
} finally {
  await stop();
  peer.closeAllConnections?.();
  peer.close();
  if (!process.env.KEEP) rmSync(home, {recursive: true, force: true, maxRetries: 5});
}
process.exitCode = failed ? 1 : 0;
