import assert from 'node:assert/strict';
import test from 'node:test';
import { desktopEnvironment, desktopShellEnvironment } from './blood.mjs';

test('AppImage terminals use the login path without the mount or relative search paths', () => {
  const env = desktopShellEnvironment({
    APPDIR: '/tmp/.mount_Open',
    PATH: '/tmp/.mount_Open/:/usr/local/bin::./tools:/tmp/.mount_Open/usr/sbin:/usr/bin',
    SHELL: '/bin/zsh',
    ELECTRON_RUN_AS_NODE: '1',
  }, 'linux');
  assert.deepEqual(env, { OPENCHAMBER_TERMINAL_PATH: '/usr/local/bin:/usr/bin', SHELL: '/bin/zsh' });
});

test('Windows terminals keep drive paths and executable extensions for command lookup', () => {
  const env = desktopShellEnvironment({
    PATH: 'C:\\Program Files\\Git\\bin;tools;D:\\bin',
    PATHEXT: '.EXE;.CMD',
  }, 'win32');
  assert.deepEqual(env, {
    OPENCHAMBER_TERMINAL_PATH: 'C:\\Program Files\\Git\\bin;D:\\bin',
    PATHEXT: '.EXE;.CMD',
  });
});

test('the desktop server gets the account service the app was started with', () => {
  const names = ['OPENCHAMBER_ACCOUNT_API_URL', 'OPENCHAMBER_ACCOUNT_RELAY_URL'];
  const saved = names.map(name => process.env[name]);
  const launch = () => desktopEnvironment({ directory: '/work', root: '/app', profile: '/profile', version: '1.0.0' }, {});
  try {
    for (const name of names) delete process.env[name];
    for (const name of names) assert.equal(name in launch(), false);
    process.env.OPENCHAMBER_ACCOUNT_API_URL = 'http://127.0.0.1:9';
    process.env.OPENCHAMBER_ACCOUNT_RELAY_URL = 'https://relay.test';
    assert.equal(launch().OPENCHAMBER_ACCOUNT_API_URL, 'http://127.0.0.1:9');
    assert.equal(launch().OPENCHAMBER_ACCOUNT_RELAY_URL, 'https://relay.test');
  } finally {
    names.forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; });
  }
});
