import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { connectWindowBlur, linuxTransparencyPreference } from './linux-window-blur.mjs';

const posix = { skip: process.platform === 'win32' };
let directory;
before(() => { directory = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-window-blur-')); });
after(() => { fs.rmSync(directory, { recursive: true, force: true }); });

const fakeHelper = (name, body) => {
  const file = path.join(directory, name);
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
};
const session = () => ({ PATH: process.env.PATH, WAYLAND_DISPLAY: 'wayland-1' });

test('the Linux setting is off until turned on and survives a restart', async () => {
  const preference = () => linuxTransparencyPreference(directory);
  assert.equal(preference().read(), false);
  await preference().write(true);
  assert.equal(preference().read(), true);
  await preference().write(false);
  await preference().write(false);
  assert.equal(preference().read(), false);
});

// Reports what the app would find in main.log.
const connect = async (helper, options = {}) => {
  const env = session();
  const reports = [];
  const blur = await connectWindowBlur({
    helper, enabled: true, env, timeoutMs: 300, report: (_level, message, details) => reports.push([message, details]), ...options,
  });
  return { blur, env, reports };
};
// Like the real helper: `serve` hands out a display, and a `probe` through that display gets an answer.
const SERVE = 'if [ "$1" = serve ]; then echo wayland-9; read -r _; exit 0; fi';
const ANSWER = 'if [ "$1 $WAYLAND_DISPLAY" = "probe wayland-9" ]; then echo supported; exit 0; fi';
const serving = (name) => fakeHelper(name, `${SERVE}\n${ANSWER}\nexit 1`);
const NOT_CARRIED = 'the helper started but does not carry a connection; windows stay solid';

test('the app connects through the helper and later processes do not', posix, async () => {
  const { blur, env, reports } = await connect(serving('serve'));
  assert.deepEqual([blur.supported, blur.active, env.WAYLAND_DISPLAY], [true, true, 'wayland-9']);
  blur.restore();
  assert.equal(env.WAYLAND_DISPLAY, 'wayland-1');
  assert.deepEqual(reports, []);
});

test('with the setting off the app only learns that blur is available', posix, async () => {
  const helper = fakeHelper('probe', '[ "$1" = probe ] && echo supported');
  const { blur, env, reports } = await connect(helper, { enabled: false });
  assert.deepEqual([blur.supported, blur.active, env.WAYLAND_DISPLAY], [true, false, 'wayland-1']);
  assert.deepEqual(reports, []);
});

for (const [name, body, reason] of [
  ['dies after answering', 'if [ "$1" = serve ]; then echo wayland-9; exit 1; fi\nexit 1', 'exit code 1'],
  ['answers and dies while the connection is checked', `if [ "$1" = serve ]; then echo wayland-9; exit 1; fi\nsleep 0.1\n${ANSWER}`, 'it stopped'],
  ['drops connections', `${SERVE}\nexit 1`, 'exit code 1'],
  ['freezes after answering', `${SERVE}\nexec sleep 30`, 'no answer within 300 ms'],
]) {
  test(`the app starts with solid windows when the helper ${name}`, posix, async () => {
    const { blur, env, reports } = await connect(fakeHelper(name.replaceAll(' ', '-'), body));
    assert.deepEqual([blur.supported, blur.active, env.WAYLAND_DISPLAY], [true, false, 'wayland-1']);
    assert.deepEqual(reports, [[NOT_CARRIED, { reason }]]);
  });
}

for (const [name, body, reason] of [
  ['crashes', 'kill -ABRT $$', /^SIGABRT$/],
  ['hangs', 'exec sleep 30', /^no answer within 300 ms$/],
  ['is missing', null, /ENOENT/],
]) {
  test(`the app starts with solid windows when the helper ${name}`, posix, async () => {
    const helper = body === null ? path.join(directory, 'absent') : fakeHelper(name, body);
    const { blur, env, reports } = await connect(helper);
    assert.deepEqual([blur.supported, blur.active, env.WAYLAND_DISPLAY], [false, false, 'wayland-1']);
    assert.equal(reports.length, 1);
    assert.equal(reports[0][0], 'the helper did not start');
    assert.match(reports[0][1].reason, reason);
  });
}

test('a compositor without blur is no failure', posix, async () => {
  const helper = fakeHelper('refuses', 'exit 1');
  const off = await connect(helper, { enabled: false });
  assert.deepEqual([off.blur.supported, off.reports], [false, []]);
  const on = await connect(helper);
  assert.deepEqual([on.blur.supported, on.blur.active], [false, false]);
  assert.deepEqual(on.reports.map(([message]) => message), ['the helper found no window blur here; windows stay solid']);
});

test('the death of a helper in use is reported', posix, async () => {
  const pidFile = path.join(directory, 'pid');
  const helper = fakeHelper('killed', `if [ "$1" = serve ]; then echo $$ > '${pidFile}'; fi\n${SERVE}\n${ANSWER}`);
  let reported;
  // The app does not wait for its helper, so something else has to keep this process alive.
  const alive = net.createServer().listen(0);
  const report = new Promise((resolve) => { reported = (...line) => resolve(line); });
  const { blur } = await connect(helper, { report: reported });
  assert.equal(blur.active, true);
  process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGKILL');
  assert.deepEqual(await report, ['error', 'the helper stopped, and the app closes with it', { code: null, signal: 'SIGKILL' }]);
  alive.close();
});

test('what the helper prints before it dies is in the log', posix, async () => {
  const logFile = path.join(directory, 'logs', 'main.log');
  await connect(fakeHelper('panics', 'echo "thread main panicked" >&2; kill -ABRT $$'), { logFile });
  assert.match(fs.readFileSync(logFile, 'utf8'), /thread main panicked/);
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  test(`${signal} while the app starts leaves no failed start behind`, posix, async () => {
    const userData = fs.mkdtempSync(path.join(directory, 'user-data-'));
    const record = path.join(userData, 'window-transparency-start');
    fs.writeFileSync(path.join(userData, 'window-transparency-enabled'), '');
    const script = `
      import fs from 'node:fs';
      import { startWindowBlur } from ${JSON.stringify(new URL('./linux-window-blur-start.mjs', import.meta.url).href)};
      await startWindowBlur({ userData: ${JSON.stringify(userData)}, connect: async () => ({ supported: true, active: true }) });
      fs.writeSync(1, fs.readFileSync(${JSON.stringify(record)}));
      setInterval(() => {}, 1000);
    `;
    const app = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
    const [state] = await once(app.stdout, 'data');
    assert.equal(String(state), 'starting');
    app.kill(signal);
    assert.deepEqual(await once(app, 'exit'), [0, null]);
    assert.equal(fs.existsSync(record), false);
  });
}

test('a signal that arrives while the main module loads still reaches it', posix, async () => {
  const userData = fs.mkdtempSync(path.join(directory, 'user-data-'));
  fs.writeFileSync(path.join(userData, 'window-transparency-enabled'), '');
  const script = `
    import { execFileSync } from 'node:child_process';
    import { reclaimQuitSignals, startWindowBlur, takeOverQuitSignal } from ${JSON.stringify(new URL('./linux-window-blur-start.mjs', import.meta.url).href)};
    await startWindowBlur({ userData: ${JSON.stringify(userData)}, connect: async () => ({ supported: true, active: true }) });
    await reclaimQuitSignals();
    execFileSync('kill', ['-TERM', String(process.pid)]);
    takeOverQuitSignal('SIGTERM', () => process.exit(42));
    setTimeout(() => process.exit(1), 5000);
  `;
  const app = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: 'inherit' });
  assert.deepEqual(await once(app, 'exit'), [42, null]);
});
