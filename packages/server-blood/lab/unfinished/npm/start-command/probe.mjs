// node probe.mjs <install root holding node_modules> : prints observed behavior of `node build/server/index.js` as JSON.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { join } from 'node:path';

const web = join(process.argv[2], 'node_modules/@openchamber/web');
const only = process.argv[3];
const entry = join(web, 'build/server/index.js');
const password = 'fake-index-start-password-0123456789ab';
const out = {};
const pause = ms => new Promise(r => setTimeout(r, ms));
let round = 0;
let port = 4300;

const processes = () => fs.readdirSync('/proc').filter(p => /^\d+$/.test(p) && +p !== process.pid && +p !== 1).flatMap(pid => {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    if (stat.slice(stat.lastIndexOf(')') + 2)[0] === 'Z') return [];
    return [`${pid} ${fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ').slice(0, 160)}`];
  } catch { return []; }
}).filter(line => !/probe\.mjs|^\d+ (bwrap|timeout|bash) /.test(line));
const listeners = () => ['tcp', 'tcp6'].flatMap(n => fs.readFileSync(`/proc/net/${n}`, 'utf8').trim().split('\n').slice(1))
  .map(l => l.trim().split(/\s+/)).filter(r => r[3] === '0A')
  .map(r => `${/^0+$/.test(r[1].split(':')[0]) ? 'any' : 'loopback'}:${parseInt(r[1].split(':')[1], 16)}`).sort();

function launch(args, { env = {}, file = entry, node = [], stdio = ['ignore', 'pipe', 'pipe'] } = {}) {
  const home = `/home/t${++round}/w`;
  fs.mkdirSync(`${home}/project`, { recursive: true, mode: 0o700 });
  fs.mkdirSync(`${home}/profile`, { mode: 0o700 });
  const child = spawn(process.execPath, [...node, ...(file ? [file] : []), ...args], { cwd: `${home}/project`, stdio,
    env: { PATH: '/usr/bin:/bin', HOME: home, OPENCHAMBER_DATA_DIR: `${home}/profile`, OPENCHAMBER_RELAY_HOST: 'off', ...env } });
  child.text = '';
  child.stdout?.on('data', d => { child.text += d; });
  child.stderr?.on('data', d => { child.text += d; });
  child.done = once(child, 'exit').then(([code, signal]) => signal ?? code);
  return child;
}
const settle = async (child, ms) => Promise.race([child.done, pause(ms).then(() => 'running')]);
async function health(child, p, ms = 90000) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const r = await fetch(`http://127.0.0.1:${p}/health`).catch(() => null);
    if (r?.ok) return r.json();
    if (child.exitCode !== null || child.signalCode) return null;
    await pause(150);
  }
  return null;
}
async function core(p, ms = 90000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(300)) {
    const h = await fetch(`http://127.0.0.1:${p}/health`).then(r => r.json(), () => null);
    if (h?.isOpenCodeReady) return true;
  }
  return false;
}
async function leftovers() {
  for (let i = 0; i < 50; i++) { if (!processes().length && !listeners().length) return 'none'; await pause(200); }
  const left = processes();
  for (const line of left) try { process.kill(parseInt(line), 'SIGKILL'); } catch {}
  await pause(300);
  return `${left.length} processes: ${left.map(l => l.split(' ').slice(1, 3).join(' ').replace(/\/home\/t\d+\/w|\/[^ ]*\//g, '')).join(', ')}`;
}
async function test(name, run) {
  if (only && !name.includes(only)) return;
  try { out[name] = await run(); } catch (error) { out[name] = `ERROR ${error.message}`; }
  out[name] = `${out[name]}; left: ${await leftovers()}`;
  console.error(name, '=>', out[name]);
}
const clean = (text, p) => text.trim().split('\n').filter(l => l.trim() && !/^\s+(at|errno|code|syscall|address|port)\b|^\s*}/.test(l)).slice(0, 3)
  .join(' | ').replaceAll(String(p), 'PORT').replace(/\/home\/t\d+\/w/g, 'HOME').slice(0, 330);
const status = (p, path, headers = {}) => fetch(`http://127.0.0.1:${p}${path}`, { headers, redirect: 'manual' }).then(r => r.status);

await test('start --port N --api-only', async () => {
  const p = ++port; const c = launch(['--port', `${p}`, '--api-only']);
  const h = await health(c, p); if (!h) return `no server, exit ${await settle(c, 100)} ${clean(c.text, p)}`;
  await pause(3000);
  const page = await fetch(`http://127.0.0.1:${p}/`, { headers: { accept: 'text/html' } });
  const title = /<title>(.*?)<\/title>/.exec(await page.text())?.[1];
  const json = await fetch(`http://127.0.0.1:${p}/any/page`, { headers: { accept: 'application/json' } }).then(r => r.text());
  const r = `health ok, ${await settle(c, 10)}, bind ${listeners().filter(l => l.endsWith(`:${p}`))}, / ${page.status} "${title}", json ${json.slice(0, 60)}, connect ${await status(p, '/connect')}, api ${await status(p, '/api/nothing')}`;
  c.kill('SIGTERM'); return `${r}; exit ${await settle(c, 30000)}`;
});
await test('start without --api-only', async () => {
  const p = ++port; const c = launch([`--port=${p}`]);
  if (!await health(c, p)) return `no server, exit ${await settle(c, 100)} ${clean(c.text, p)}`;
  const page = await fetch(`http://127.0.0.1:${p}/`); const body = await page.text();
  c.kill('SIGTERM'); const code = await settle(c, 30000);
  return `/ ${page.status} ${/<title>(.*?)<\/title>/.exec(body)?.[1]}; exit ${code}; said ${/listening on .*/.exec(c.text)?.[0].replace(String(p), 'PORT')}`;
});
await test('OPENCHAMBER_API_ONLY=true', async () => {
  const p = ++port; const c = launch(['--port', `${p}`], { env: { OPENCHAMBER_API_ONLY: 'true' } });
  if (!await health(c, p)) return `no server, exit ${await settle(c, 100)}`;
  const page = await fetch(`http://127.0.0.1:${p}/`, { headers: { accept: 'text/html' } }); const body = await page.text();
  c.kill('SIGTERM'); return `/ ${page.status} ${/<title>(.*?)<\/title>/.exec(body)?.[1]}; exit ${await settle(c, 30000)}`;
});
for (const [name, args, env] of [['--ui-password', ['--ui-password', password], {}], ['OPENCHAMBER_UI_PASSWORD', [], { OPENCHAMBER_UI_PASSWORD: password }],
  ['OPENCODE_UI_PASSWORD', [], { OPENCODE_UI_PASSWORD: password }], ['OPENCHAMBER_UI_PASSWORD_FILE', [], { OPENCHAMBER_UI_PASSWORD_FILE: '/tmp/password' }]]) {
  await test(`password from ${name}`, async () => {
    fs.writeFileSync('/tmp/password', `${password}\n`, { mode: 0o600 });
    const p = ++port; const c = launch(['--port', `${p}`, '--api-only', ...args], { env });
    if (!await health(c, p)) return `no server, exit ${await settle(c, 100)} ${clean(c.text, p)}`;
    const site = `http://127.0.0.1:${p}`; const same = { origin: site, 'sec-fetch-site': 'same-origin' };
    const login = pass => fetch(`${site}/auth/session`, { method: 'POST', headers: { ...same, 'content-type': 'application/json' }, body: JSON.stringify({ password: pass }) });
    const bad = (await login('wrong')).status; const good = await login(password);
    const cookie = good.headers.getSetCookie().map(x => x.split(';')[0]).join('; ');
    const r = `settings: no sign-in ${await status(p, '/api/config/settings')}, bad token ${await status(p, '/api/config/settings', { authorization: 'Bearer x' })}, signed in ${await status(p, '/api/config/settings', { ...same, cookie })}, `
      + `foreign Origin ${await status(p, '/api/config/settings', { cookie, origin: 'https://other.invalid' })}; login wrong ${bad}, right ${good.status}; password printed ${c.text.includes(password)}`;
    c.kill('SIGTERM'); return `${r}; exit ${await settle(c, 30000)}`;
  });
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) await test(`${signal} with OpenCode running`, async () => {
  const p = ++port; const c = launch(['--port', `${p}`, '--api-only']);
  if (!await health(c, p)) return `no server, exit ${await settle(c, 100)}`;
  const ready = await core(p); const before = processes().length;
  c.kill(signal); return `OpenCode ${ready}, ${before > 1 ? 'children' : 'no children'}; exit ${await settle(c, 30000)}`;
});
await test('SIGINT twice', async () => {
  const p = ++port; const c = launch(['--port', `${p}`, '--api-only']);
  if (!await health(c, p)) return `no server, exit ${await settle(c, 100)}`;
  await core(p); c.kill('SIGINT'); await pause(60); c.kill('SIGINT'); return `exit ${await settle(c, 30000)}`;
});
await test('SIGTERM while starting', async () => {
  const p = ++port; const c = launch(['--port', `${p}`, '--api-only']);
  for (let i = 0; i < 600 && processes().length < 2 && c.exitCode === null; i++) await pause(20);
  c.kill('SIGTERM'); const code = await settle(c, 45000); return `stopped ${code !== 'running'}`;
});
await test('occupied port', async () => {
  const p = ++port; const s = createServer().listen(p, '127.0.0.1'); await once(s, 'listening');
  try { const c = launch(['--port', `${p}`, '--api-only']); return `exit ${await settle(c, 60000)}: ${clean(c.text, p)}`; } finally { s.close(); }
});
await test('--host 0.0.0.0 without a password', async () => {
  const p = ++port; const c = launch(['--port', `${p}`, '--host', '0.0.0.0', '--api-only']);
  const r = `exit ${await settle(c, 25000)}: ${clean(c.text, p)}`; c.kill('SIGKILL'); return r;
});
await test('--host 0.0.0.0 with a password', async () => {
  const p = ++port; const c = launch(['--port', `${p}`, '--host', '0.0.0.0', '--api-only', '--ui-password', password]);
  if (!await health(c, p)) return `no server, exit ${await settle(c, 100)} ${clean(c.text, p)}`;
  const r = `bind ${listeners().filter(l => l.endsWith(`:${p}`))}, settings no sign-in ${await status(p, '/api/config/settings')}`; c.kill('SIGTERM'); return `${r}; exit ${await settle(c, 30000)}`;
});
await test('OPENCHAMBER_HOST=0.0.0.0 in enterprise mode', async () => {
  const p = ++port; const c = launch(['--port', `${p}`, '--api-only', '--ui-password', password], { env: { OPENCHAMBER_HOST: '0.0.0.0', OPENCHAMBER_ENTERPRISE_MODE: '1' } });
  const r = `exit ${await settle(c, 25000)}: ${clean(c.text, p)}`; c.kill('SIGKILL'); return r;
});
await test('unreadable password file', async () => {
  const p = ++port; const c = launch(['--port', `${p}`, '--api-only'], { env: { OPENCHAMBER_UI_PASSWORD_FILE: '/tmp/none' } });
  const r = `exit ${await settle(c, 25000)}: ${clean(c.text, p)}`; c.kill('SIGKILL'); return r;
});
await test('forked with IPC, --port 0', async () => {
  const c = launch(['--port', '0', '--api-only'], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const m = await Promise.race([once(c, 'message').then(x => x[0]), pause(60000), c.done.then(() => null)]);
  if (!m) return `no message, exit ${await settle(c, 100)}`;
  const h = await health(c, m.port, 20000); c.kill('SIGTERM');
  return `${JSON.stringify({ ...m, port: m.port > 0 })}, health ${Boolean(h)}; exit ${await settle(c, 30000)}`;
});
fs.symlinkSync(entry, '/tmp/linked.js'); fs.symlinkSync(web, '/tmp/linked-web');
for (const [name, file] of [['symlink to index.js', '/tmp/linked.js'], ['symlink to the package', '/tmp/linked-web/build/server/index.js'],
  ['build/server/runtime.js', join(web, 'build/server/runtime.js')], ['build/server/bundle.js', join(web, 'build/server/bundle.js')], ['build/server directory', join(web, 'build/server')]])
  await test(`run via ${name}`, async () => {
    const p = ++port; const c = launch(['--port', `${p}`, '--api-only'], { file });
    const r = await Promise.race([health(c, p, 25000), c.done]); const live = c.exitCode === null; c.kill('SIGTERM');
    return `${live && r ? 'server' : 'no server'}, exit ${await settle(c, 30000)} ${clean(c.text, p).slice(0, 80)}`;
  });
for (const [name, args] of [['import', ['--input-type=module', '-e', "const m=await import('@openchamber/web');console.log(Object.keys(m).sort().join())"]],
  ['import with index.js arguments', ['--input-type=module', '-e', "process.argv.push('--port','4999','--api-only');const m=await import('@openchamber/web/server/index.js');console.log(typeof m.startWebUiServer)"]],
  ['require', ['-e', "console.log(Object.keys(require('@openchamber/web')).sort().join())"]]])
  await test(name, async () => {
    const c = spawn(process.execPath, args, { cwd: process.argv[2], stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', HOME: '/home', OPENCHAMBER_DATA_DIR: '/home/imported' } });
    c.text = ''; for (const s of [c.stdout, c.stderr]) s.on('data', d => { c.text += d; });
    c.done = once(c, 'exit').then(x => x[0]); await pause(1500); const ports = listeners();
    const code = await settle(c, 20000); c.kill('SIGKILL'); return `exit ${code === 'running' ? 'none' : code}, listeners ${ports.length}, children ${processes().length ? 'yes' : 'no'}: ${/ERR_\w+/.exec(c.text)?.[0] ?? clean(c.text, 0)}`;
  });
await test('startWebUiServer', async () => {
  const p = ++port; const c = launch(['--input-type=module', '-e', `const {startWebUiServer:s}=await import(${JSON.stringify(entry)});const h=await s({port:${p},uiPassword:${JSON.stringify(password)},attachSignals:false,exitOnShutdown:false});
    const g=x=>fetch('http://127.0.0.1:${p}'+x).then(r=>r.status);console.log('R',h.getPort()===${p},await g('/health'),await g('/'),await g('/api/config/settings'));await h.stop();console.log('R stopped',h.httpServer.listening);process.exit(0)`], { file: null });
  return `exit ${await settle(c, 90000)}: ${c.text.split('\n').filter(l => l.startsWith('R')).join(' ')}`;
});
await test('openchamber serve', async () => {
  const p = ++port; const pkg = JSON.parse(fs.readFileSync(join(web, 'package.json'))); const bin = join(web, pkg.bin.openchamber);
  const c = bin.endsWith('.js') ? launch(['serve', '--foreground', '--port', `${p}`, '--ui-password', password], { file: bin })
    : launch(['-e', `process.execve(${JSON.stringify(bin)},[${JSON.stringify(bin)},'serve','--foreground','--port','${p}','--ui-password',${JSON.stringify(password)}],process.env)`], { file: null });
  if (!await health(c, p)) return `no server, exit ${await settle(c, 100)} ${clean(c.text, p)}`;
  const r = `/ ${await status(p, '/')}, settings no sign-in ${await status(p, '/api/config/settings')}`; c.kill('SIGTERM'); return `${r}; exit ${await settle(c, 30000)}`;
});
console.log(JSON.stringify(out, null, 1));
