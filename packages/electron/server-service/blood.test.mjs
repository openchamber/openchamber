import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { launchBloodChild } from '../../server-blood/host/controller.mjs';
import { desktopEnvironment, desktopShellEnvironment, profileTaken, restartOlderServers } from './blood.mjs';

const launch = (source, platform = 'linux', options = {}) => desktopEnvironment(
  { directory: '/work', root: '/app', profile: '/profile', version: '1.0.0', windowChannel: () => {} },
  { uiPassword: 'from-settings', ...options }, source, platform);

test('AppImage programs use the login path without the mount or relative search paths', () => {
  const env = desktopShellEnvironment({
    APPDIR: '/tmp/.mount_Open',
    ARGV0: 'OpenChamber.AppImage',
    PATH: '/tmp/.mount_Open/:/usr/local/bin::./tools:/tmp/.mount_Open/usr/sbin:/usr/bin',
    LD_LIBRARY_PATH: '/tmp/.mount_Open/usr/lib:/opt/cuda/lib',
    SHELL: '/bin/zsh',
    ELECTRON_RUN_AS_NODE: '1',
  }, 'linux');
  assert.deepEqual(env, {
    APPDIR: '/tmp/.mount_Open',
    PATH: '/usr/local/bin:/usr/bin', OPENCHAMBER_TERMINAL_PATH: '/usr/local/bin:/usr/bin',
    LD_LIBRARY_PATH: '/opt/cuda/lib',
    SHELL: '/bin/zsh',
  });
});

test('the server gets every variable of the person, with the path and keys of the login shell', () => {
  const person = {
    PATH: '/opt/homebrew/bin:/usr/bin', ANTHROPIC_API_KEY: 'sk-invented', HTTPS_PROXY: 'http://127.0.0.1:9',
    SSH_AUTH_SOCK: '/tmp/agent.sock', GH_TOKEN: 'invented', NODE_OPTIONS: '--max-old-space-size=4096', JAVA_HOME: '/java',
    OPENCHAMBER_CHATS_DIR: '/chats', OPENCHAMBER_UI_SESSION_TTL_HOURS: '2',
  };
  const env = launch(person);
  for (const [name, value] of Object.entries(person)) assert.equal(env[name], value, name);
  assert.equal(launch({}).PATH, '/usr/bin:/bin');
});

test('the login shell adds what the app lacks and its folders come first', () => {
  const env = desktopEnvironment({
    directory: '/work', root: '/app', profile: '/profile', version: '1.0.0',
    loginShellEnv: { PATH: '/nvm/bin:/usr/bin', OPENAI_API_KEY: 'shell', EDITOR: 'vim', PWD: '/elsewhere', OPENCHAMBER_LOCAL_TOKEN: 'inherited' },
  }, {}, { PATH: '/home/me/.local/bin:/usr/bin', EDITOR: 'nano', OPENAI_API_KEY: '' }, 'linux');
  assert.equal(env.PATH, '/nvm/bin:/usr/bin:/home/me/.local/bin');
  assert.equal(env.OPENAI_API_KEY, 'shell');
  assert.equal(env.EDITOR, 'nano');
  assert.equal('PWD' in env, false);
  assert.notEqual(env.OPENCHAMBER_LOCAL_TOKEN, 'inherited');
  assert.equal(env.no_proxy, 'localhost,127.0.0.1');
});

test('inherited launch settings, passwords and channels never reach the server', () => {
  const env = launch({
    OPENCHAMBER_LOCAL_TOKEN: 'inherited', OPENCHAMBER_LOCAL_UI_PASSWORD: 'inherited', OPENCHAMBER_LOCAL_ANYTHING_NEW: 'inherited',
    OPENCHAMBER_UI_PASSWORD: 'inherited', OPENCHAMBER_UI_PASSWORD_FILE: 'inherited', OPENCHAMBER_HANDOFF: 'inherited',
    OPENCHAMBER_UPDATE_OWNER: 'inherited', OPENCHAMBER_EMBEDDED_UPDATES: 'inherited', OPENCHAMBER_SERVICE_TOKEN: 'inherited',
    OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE: 'inherited', OPENCHAMBER_DATA_DIR: 'inherited', OPENCHAMBER_RUNTIME: 'inherited',
    OPENCHAMBER_VERSION: 'inherited', ELECTRON_RUN_AS_NODE: 'inherited', NODE_CHANNEL_FD: 'inherited',
  });
  assert.deepEqual(Object.entries(env).filter(([, value]) => value === 'inherited'), []);
  assert.equal(env.OPENCHAMBER_LOCAL_UI_PASSWORD, 'from-settings');
  assert.equal(env.OPENCHAMBER_RUNTIME, 'desktop');
  assert.equal('OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE' in env, false);
});

test('settings of another launch stay out, an OpenCode of the person is passed on', () => {
  const source = {
    OPENCHAMBER_HOST: '0.0.0.0', OPENCHAMBER_DIST_DIR: '/old', HTTPS_PROXY: 'http://127.0.0.1:9',
    OPENCHAMBER_INJECTED_ENV: 'OPENCHAMBER_HOST,OPENCHAMBER_DIST_DIR',
    OPENCODE_JWT_SECRET: 'x', OPENCODE_HOST: 'http://127.0.0.1:4096', OPENCODE_PORT: '4096', OPENCODE_SKIP_START: 'true',
  };
  const env = launch(source);
  const windows = launch({ ...source, SystemRoot: 'C:\\Windows' }, 'win32');
  for (const name of ['OPENCHAMBER_HOST', 'OPENCHAMBER_DIST_DIR']) assert.equal(name in env, false, name);
  for (const name of ['OPENCODE_HOST', 'OPENCODE_PORT', 'OPENCODE_SKIP_START']) {
    assert.equal(env[name], source[name], name);
    assert.equal(windows[name], source[name], name);
  }
  assert.equal(windows.OPENCODE_JWT_SECRET, 'x');
  assert.equal(env.OPENCODE_JWT_SECRET, 'x');
  assert.equal(env.HTTPS_PROXY, 'http://127.0.0.1:9');
  assert.equal(launch({ OPENCHAMBER_HOST: 'from-person' }).OPENCHAMBER_HOST, 'from-person');
});

test('Windows names keep one spelling and the person keeps their path', () => {
  const env = launch({
    Path: 'C:\\Program Files\\Git\\bin;tools;D:\\bin', PATHEXT: '.EXE;.CMD', SYSTEMROOT: 'C:\\Windows', COMSPEC: 'D:\\other.exe',
    OpenAI_Api_Key: 'sk-invented', openchamber_local_token: 'inherited', UserProfile: 'D:\\me',
  }, 'win32');
  const names = Object.keys(env).map((name) => name.toUpperCase());
  assert.equal(new Set(names).size, names.length);
  assert.equal(env.PATH, 'C:\\Program Files\\Git\\bin;D:\\bin');
  assert.equal(env.PATHEXT, '.EXE;.CMD');
  assert.equal(env.SystemRoot, 'C:\\Windows');
  assert.equal(env.ComSpec, 'C:\\Windows\\System32\\cmd.exe');
  assert.equal(env.OpenAI_Api_Key, 'sk-invented');
  assert.notEqual(env.OPENCHAMBER_LOCAL_TOKEN, 'inherited');
  assert.equal(launch({ SystemRoot: 'C:\\Windows' }, 'win32').PATH, 'C:\\Windows\\System32;C:\\Windows');
});

test('the desktop server gets the account service the app was started with', () => {
  const names = ['OPENCHAMBER_ACCOUNT_API_URL', 'OPENCHAMBER_ACCOUNT_RELAY_URL'];
  const saved = names.map(name => process.env[name]);
  try {
    for (const name of names) delete process.env[name];
    for (const name of names) assert.equal(name in launch(process.env), false);
    process.env.OPENCHAMBER_ACCOUNT_API_URL = 'http://127.0.0.1:9';
    process.env.OPENCHAMBER_ACCOUNT_RELAY_URL = 'https://relay.test';
    assert.equal(launch(process.env).OPENCHAMBER_ACCOUNT_API_URL, 'http://127.0.0.1:9');
    assert.equal(launch(process.env).OPENCHAMBER_ACCOUNT_RELAY_URL, 'https://relay.test');
  } finally {
    names.forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; });
  }
});

test('a server that leaves before it is ready says why, without the key of the window', { skip: process.platform === 'win32' }, async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-start-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const binary = path.join(directory, 'server');
  fs.writeFileSync(binary, '#!/bin/sh\necho "first" >&2\necho "Profile unavailable: window-key" >&2\nexit 78\n', { mode: 0o755 });
  const lines = [];
  await assert.rejects(
    launchBloodChild({ binary, directory, onLine: (line) => lines.push(line) }, { desktopClientToken: 'window-key' }, () => ({})),
    { message: 'Blood exited before startup completed (code 78): Profile unavailable: ***' },
  );
  assert.deepEqual(lines, ['first', 'Profile unavailable: ***']);
});

test('the app restarts older background servers, unless one stays that it cannot replace', { skip: process.platform === 'win32' }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'older-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const profile = path.join(root, 'profile');
  fs.mkdirSync(path.join(root, 'bin'));
  fs.mkdirSync(path.join(profile, 'run'), { recursive: true });
  const calls = path.join(root, 'calls');
  const write = (...instances) => fs.writeFileSync(path.join(root, 'bin/openchamber'), `#!/bin/sh
echo "$OPENCHAMBER_DATA_DIR $*" >> '${calls}'
case $1 in status) echo '${JSON.stringify({ instances })}';; *) echo '{"results":[{"ok":true,"toPort":4801}]}';; esac
`, { mode: 0o755 });
  const start = () => restartOlderServers({ root, profile, env: { PATH: '/usr/bin:/bin' }, platform: 'linux', settleMs: 1 });
  const old = { runtime: 'cli', port: 4801, pid: 11, launchMode: 'daemon', olderVersion: true };
  write(old);
  assert.deepEqual(await start(), []);
  assert.equal(fs.existsSync(calls), false);
  fs.writeFileSync(path.join(profile, 'run/openchamber-4801.pid'), '11');
  for (const other of [{ ...old, launchMode: 'foreground' }, { runtime: 'cli', port: 4802, pid: 12, launchMode: 'daemon' }]) {
    write(old, other);
    assert.deepEqual(await start(), []);
  }
  assert.doesNotMatch(fs.readFileSync(calls, 'utf8'), /restart/);
  write(old);
  assert.deepEqual(await start(), [4801]);
  assert.match(fs.readFileSync(calls, 'utf8'), new RegExp(`${profile} restart --json\\n$`));
  assert.equal(profileTaken(new Error('Blood exited (code 78): Another server already uses /p: why\nmore')), 'Another server already uses /p: why');
  assert.equal(profileTaken(new Error('port is busy')), null);
});
