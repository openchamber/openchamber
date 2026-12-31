import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const PACKAGE = '/tmp/opencode/package';
const API = 3902;
const password = 'synthetic-dev-password-0123456789abcdef';
const serverOnly = process.argv.includes('--server-only');
const page = serverOnly ? `http://127.0.0.1:${API}` : 'http://localhost:5180';
const opencode = '/tmp/home/opencode';
writeFileSync(opencode, '#!/bin/sh\nexec /tmp/tools/bun --no-env-file /check/opencode.mjs "$@"\n');
chmodSync(opencode, 0o755);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let passed = 0;
const pass = (label) => { passed += 1; console.log(`ok ${label}`); };
async function until(label, read, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out: ${label}`);
    await sleep(100);
  }
}

function processes() {
  return readdirSync('/proc').filter((name) => /^\d+$/.test(name)).flatMap((pid) => {
    try {
      return [{ pid: Number(pid), command: readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ').trim(), state: readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1)[0] }];
    } catch { return []; }
  }).filter(({ command, state }) => state !== 'Z' && !command.startsWith('bwrap '));
}
const running = (pattern) => processes().filter(({ command }) => pattern.test(command));
const blood = () => running(/^\/tmp\/opencode\/package\/libexec\/server /);
const engines = () => running(/\/check\/opencode\.mjs/);
const vites = () => running(/vite.*--strictPort/);
const temporary = () => readdirSync('/tmp/opencode').filter((name) => name !== 'package' && name !== 'damaged' && !name.startsWith('.'));

function dev(env = {}) {
  const command = serverOnly ? ['/tmp/tools/bun', 'run', 'start:blood'] : ['/tmp/tools/node', './scripts/dev-web-hmr.mjs'];
  const child = spawn(command[0], command.slice(1), {
    cwd: '/repo', stdio: ['pipe', 'pipe', 'pipe'], detached: serverOnly,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'C.UTF-8', OPENCHAMBER_HMR_BLOOD: PACKAGE,
      OPENCHAMBER_LOCAL_UI_PASSWORD: password, OPENCHAMBER_LOCAL_OPENCODE_BINARY: opencode, ...env },
  });
  const run = { child, text: '', exit: once(child, 'exit') };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { run.text += chunk; });
  return run;
}
const seen = (run, text, count = 1) => until(text, () => {
  if (run.child.exitCode !== null) throw new Error(`Launcher exited: ${run.text.slice(-1500)}`);
  return run.text.split(text).length > count;
});

async function refused(label, env, text) {
  const run = dev(env);
  const [code] = await run.exit;
  assert.equal(code, 1, run.text);
  assert.ok(run.text.includes(text), run.text);
  assert.equal(vites().length + blood().length + engines().length, 0);
  assert.deepEqual(temporary(), []);
  pass(`refused: ${label}`);
}

const call = (path, { origin = page, cookie, body, site = 'same-origin', base = page } = {}) => {
  const headers = { 'sec-fetch-site': site };
  if (origin) headers.origin = origin;
  if (cookie) headers.cookie = cookie;
  if (body) headers['content-type'] = 'application/json';
  return fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST', headers,
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(60_000),
  });
};
const signIn = (options) => call('/auth/session', { body: { password }, ...options });
const signedIn = async (cookie) => {
  const response = await call('/auth/session', { cookie, origin: null });
  return response.status === 200 && (await response.json()).authenticated === true;
};
async function socket(origin, cookie) {
  const peer = new WebSocket(`${page.replace('http', 'ws')}/api/global/event/ws`, { headers: { origin, cookie } });
  return new Promise((resolve) => {
    const timer = setTimeout(() => { peer.close(); resolve('timeout'); }, 8000);
    peer.onopen = () => { clearTimeout(timer); peer.close(); resolve('open'); };
    peer.onclose = () => { clearTimeout(timer); resolve('refused'); };
    peer.onerror = () => {};
  });
}

async function finish(run, signal, code) {
  const started = Date.now();
  if (serverOnly) process.kill(-run.child.pid, signal);
  else run.child.kill(signal);
  assert.deepEqual(await run.exit, [code, null], run.text.slice(-1500));
  assert.equal(blood().length + engines().length + vites().length, 0, JSON.stringify(processes()));
  assert.deepEqual(temporary(), []);
  return Date.now() - started;
}

if (serverOnly) {
  assert.ok(!existsSync('/repo/packages/web'));
  await refused('unsafe CLI port', { OPENCHAMBER_HMR_API_PORT: '6000' }, 'browser-unsafe');
  const run = dev();
  await seen(run, '[dev] API server: prebuilt Blood');
  const health = await (await call('/health', { origin: null })).json();
  assert.ok(health.status === 'ok' && health.runtime === 'blood' && health.isOpenCodeReady);
  assert.equal(await (await call('/', { origin: null })).text(), readFileSync(`${PACKAGE}/dist/index.html`, 'utf8'));
  const answer = await signIn();
  assert.equal(answer.status, 200, await answer.clone().text());
  const cookie = answer.headers.get('set-cookie').split(';')[0];
  const stream = async () => {
    assert.equal(blood().length, 1);
    assert.equal(engines().length, 1);
    assert.equal(vites().length, 0);
    const response = await fetch(`${page}/api/event`, {
      headers: { cookie, origin: page, 'sec-fetch-site': 'same-origin', accept: 'text/event-stream' },
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/event-stream/);
    const reader = response.body.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /: connected/);
    await reader.cancel();
  };
  await stream();
  const review = process.argv.includes('--review');
  const posts = () => existsSync('/tmp/home/review-posts')
    ? readFileSync('/tmp/home/review-posts', 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  if (review) {
    const directory = `/tmp/opencode/${temporary().find(name => name.startsWith('oc-dev-'))}/project`;
    writeFileSync('/tmp/home/review-root', directory);
    const body = { directory, originalSessionID: 'ses_source', reviewSessionID: 'ses_review',
      prompts: { reviewStart: 'Check', reviewRules: 'Rules', feedbackToImplementer: 'Fix', responseToReviewer: 'Read' } };
    const started = await call('/api/auto-review/runs', { cookie, body });
    assert.equal(started.status, 200, await started.clone().text());
    assert.equal((await started.json()).run.status, 'running');
    await until('first inert review prompt', () => posts().length >= 3, 8000);
    assert.deepEqual(posts().map(p => p.pathname), ['synthetic', 'synthetic', 'prompt'].map(route => `/api/session/ses_review/${route}`));
    assert.ok(posts().slice(0, 2).every(p => p.value.resume === false));
    assert.equal(posts()[2].value.text, 'Check');
  }
  const first = blood()[0].pid;
  const engine = engines()[0].pid;
  run.child.stdin.write('rs\nrs\n');
  await seen(run, '[dev] Blood server is ready');
  await stream();
  assert.notEqual(blood()[0].pid, first);
  assert.notEqual(engines()[0].pid, engine);
  assert.equal(run.text.split('[dev] Restarting the Blood server').length, 2);
  if (review) {
    await until('replayed inert review prompt', () => posts().length >= 6, 8000);
    assert.deepEqual(posts().slice(0, 3), posts().slice(3));
    const stopped = await fetch(`${page}/api/auto-review/runs/ses_source`, {
      method: 'DELETE', headers: { cookie, origin: page, 'sec-fetch-site': 'same-origin' },
    });
    assert.equal(stopped.status, 200, await stopped.clone().text());
    assert.equal((await stopped.json()).run, null);
    run.child.stdin.write('rs\n');
    await seen(run, '[dev] Blood server is ready', 2);
    await stream();
    assert.deepEqual((await (await call('/api/auto-review', { cookie })).json()).runs, []);
    await sleep(2500);
    assert.equal(posts().length, 6);
    pass('owner review: same context and prompt IDs after 503 and restart, no delivery after cancellation and restart');
  }
  await finish(run, 'SIGINT', 130);
  pass('native dev without web: authenticated SSE, one restart, same session, clean stop');
  process.exit(0);
}

await refused('no password', { OPENCHAMBER_LOCAL_UI_PASSWORD: '' }, 'set OPENCHAMBER_LOCAL_UI_PASSWORD');
await refused('missing package', { OPENCHAMBER_HMR_BLOOD: '/tmp/opencode/none' }, 'no Blood package');
await refused('relative path', { OPENCHAMBER_HMR_BLOOD: 'package' }, 'absolute path');
await refused('network address', { OPENCHAMBER_HMR_HOST: '0.0.0.0' }, 'only on this machine');
await refused('desktop launch', { OPENCHAMBER_ELECTRON_DEV: '1' }, 'desktop app');

const other = createServer((_, response) => response.end('{"status":"ok","runtime":"blood"}')).listen(API, '127.0.0.1');
await once(other, 'listening');
await refused('occupied port', {}, 'Blood server exited');
other.closeAllConnections();
await new Promise((resolve) => other.close(resolve));

cpSync(PACKAGE, '/tmp/opencode/damaged', { recursive: true, filter: (path) => !path.includes('/libexec/oc-workflow-vm') });
await refused('damaged package', { OPENCHAMBER_HMR_BLOOD: '/tmp/opencode/damaged' }, 'Blood server exited');

const run = dev({ OPENCHAMBER_DATA_DIR: '/tmp/home/real', OPENCHAMBER_LOCAL_PROFILE: '/tmp/home/real', SYNTHETIC_SECRET: 'kept-out' });
await seen(run, '[dev] API server: prebuilt Blood');
assert.ok(run.text.indexOf(`Listening on http://127.0.0.1:${API}`) < run.text.indexOf('[dev] UI with HMR'));
const html = await until('Vite page', () => {
  if (run.child.exitCode !== null) throw new Error(`Launcher exited before Vite answered: ${run.text.slice(-1800)}`);
  return fetch(`${page}/`).then((response) => response.text(), () => '');
});
assert.ok(html.includes('/@vite/client'));
const health = await (await call('/health', { origin: null })).json();
assert.ok(health.status === 'ok' && health.runtime === 'blood' && health.isOpenCodeReady);
assert.deepEqual(running(/server\/index\.js|nodemon|dev-server-watch|build-builtin-extensions/), []);
assert.ok(!existsSync('/repo/packages/web'));
pass('page from Vite, health from Blood, no web server on disk or running');
const environment = readFileSync(`/proc/${blood()[0].pid}/environ`, 'utf8');
assert.ok(!/SYNTHETIC_SECRET|OPENCHAMBER_DATA_DIR|\/tmp\/home\/real/.test(environment));
const token = /OPENCHAMBER_LOCAL_TOKEN=(\w{64})/.exec(environment)[1];
assert.ok(!run.text.includes(password) && !run.text.includes(token));
pass("the developer's data directory stays out, secrets are not printed");

if (process.env.OC_EXPECT_NO_ORIGIN) {
  console.log('control: sign-in status', (await signIn()).status, 'socket', await socket(page, ''));
  await finish(run, 'SIGTERM', 143);
  process.exit(3);
}

const answer = await signIn();
assert.equal(answer.status, 200, await answer.clone().text());
const cookie = answer.headers.get('set-cookie').split(';')[0];
assert.ok(await signedIn(cookie));
assert.ok(!await signedIn('oc_ui_session_3902=wrong'));
assert.equal(await socket(page, cookie), 'open');
pass('sign-in and socket through Vite');
const foreign = 'http://localhost:4000';
assert.equal((await signIn({ origin: foreign, site: 'same-site' })).status, 403);
assert.equal((await signIn({ origin: foreign })).status, 403);
assert.equal(await socket(foreign, cookie), 'refused');
assert.equal((await call('/api/config/settings', { origin: null })).status, 401);
pass('another page is refused, no cookie is refused');

const saved = await fetch(`${page}/api/config/settings`, { method: 'PUT', headers: { origin: page, 'sec-fetch-site': 'same-origin', cookie, 'content-type': 'application/json' }, body: '{"fontSize":117}' });
assert.equal(saved.status, 200, await saved.clone().text());
const kept = async () => (await (await call('/api/config/settings', { cookie, origin: null })).json()).fontSize;
assert.equal(await kept(), 117);

const [vite] = vites();
let [first] = blood();
let [engine] = engines();
assert.ok(first && engine);
for (const label of ['first', 'second']) {
  const started = Date.now();
  run.child.stdin.write('rs\nrs\n');
  await seen(run, '[dev] Blood server is ready', label === 'first' ? 1 : 2);
  const [next] = blood();
  assert.ok(next.pid !== first.pid && blood().length === 1 && engines().length === 1 && engines()[0].pid !== engine.pid);
  assert.equal(vites()[0].pid, vite.pid);
  assert.ok(await signedIn(cookie));
  assert.equal(await kept(), 117);
  assert.equal(await socket(page, cookie), 'open');
  [first] = blood();
  [engine] = engines();
  pass(`${label} restart: new server and OpenCode, same page, session and settings, ${Date.now() - started} ms`);
}

const cache = '/repo/packages/ui/node_modules/.vite-dev-5180';
await until('Vite cache', () => existsSync(cache));
const { ino } = statSync(cache);
const second = dev();
assert.deepEqual(await second.exit, [1, null]);
assert.ok(second.text.includes('Address already in use'), second.text);
assert.ok(existsSync(cache) && statSync(cache).ino === ino, 'the second launcher removed the Vite cache of the first');
assert.ok(blood()[0].pid === first.pid && vites()[0].pid === vite.pid && await signedIn(cookie));
pass('a second launcher is refused, the first keeps its server, Vite cache and session');

process.kill(first.pid, 'SIGKILL');
await seen(run, 'type rs and press Enter to start it again');
await until('OpenCode gone after a crash', () => engines().length === 0, 15_000);
assert.equal(vites()[0].pid, vite.pid);
run.child.stdin.write('rs\n');
await until('recovery', async () => blood().length === 1 && await signedIn(cookie).catch(() => false));
assert.equal(await kept(), 117);
pass('crash: page stays, rs starts the server again');
pass(`Ctrl+C stops everything and removes the run's data, ${await finish(run, 'SIGINT', 130)} ms`);

const early = dev();
await until('server process', () => blood().length === 1);
pass(`stop during start, ${await finish(early, 'SIGTERM', 143)} ms`);

const busy = dev();
await seen(busy, '[dev] API server: prebuilt Blood');
const [old] = blood();
busy.child.stdin.write('rs\n');
await until('old server gone', () => !blood().some(({ pid }) => pid === old.pid));
pass(`stop during restart, ${await finish(busy, 'SIGHUP', 129)} ms`);

const taken = createServer((_, response) => response.end()).listen(5180, '127.0.0.1');
await once(taken, 'listening');
const blocked = dev();
assert.deepEqual(await blocked.exit, [1, null], blocked.text);
assert.ok(blocked.text.includes('Port 5180 is already in use'), blocked.text);
taken.closeAllConnections();
await new Promise((resolve) => taken.close(resolve));
assert.equal(blood().length + engines().length + vites().length, 0);
assert.deepEqual(temporary(), []);
pass('occupied page port: exit 1, server and OpenCode stopped');

const broken = dev();
await until('Vite page', () => fetch(page).then((response) => response.ok, () => false));
process.kill(vites().at(-1).pid, 'SIGKILL');
assert.deepEqual(await broken.exit, [1, null], broken.text);
assert.equal(blood().length + engines().length + vites().length, 0);
assert.deepEqual(temporary(), []);
pass('Vite crash: exit 1, server and OpenCode stopped');

const hung = dev();
await seen(hung, '[dev] API server: prebuilt Blood');
process.kill(blood()[0].pid, 'SIGSTOP');
const forced = await finish(hung, 'SIGTERM', 143);
assert.ok(forced >= 20_000 && hung.text.includes('did not stop within 20s'));
pass(`a hung server is killed together with OpenCode, ${forced} ms`);

const loaded = dev();
await seen(loaded, '[dev] API server: prebuilt Blood');
await until('Vite page', () => fetch(page).then((response) => response.ok, () => false));
const modules = readdirSync('/repo/packages/ui/browser/src', { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.tsx?$/.test(name) && !/\.(test|spec|d)\.|(^|\/)test\//.test(name));
const unreadable = [];
for (const name of modules) {
  const response = await fetch(`${page}/src/${name}`, { signal: AbortSignal.timeout(180_000) });
  if (response.status !== 200) unreadable.push(`${response.status} ${name}`);
  await response.arrayBuffer();
}
assert.ok(modules.length > 30);
assert.deepEqual(unreadable, []);
assert.ok(!/Failed to resolve import|Failed to run dependency scan/.test(loaded.text), loaded.text.slice(-3000));
await finish(loaded, 'SIGTERM', 143);
pass(`all ${modules.length} page modules load without packages/web`);
assert.ok(existsSync(PACKAGE));
console.log(`PASS ${passed} checks`);
process.exit(0);
