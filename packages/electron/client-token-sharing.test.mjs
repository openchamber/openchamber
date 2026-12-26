import assert from 'node:assert/strict';
import test from 'node:test';

import { createClientTokenSharing } from './client-token-sharing.mjs';

const SERVER = 'https://work.example/';

const setup = (storedToken) => {
  let hosts = [{ id: 'work', label: 'Work', url: SERVER, clientToken: storedToken }];
  const emitted = [];
  const unlockingWindow = { id: 'unlocking' };
  const gitWindow = { id: 'git' };
  const sharing = createClientTokenSharing({
    readLocalServer: () => ({ url: 'http://127.0.0.1:3000', clientToken: 'local-token' }),
    readHostsConfig: () => ({ hosts }),
    writeHostsConfig: async (input) => { hosts = input.hosts; },
    appWindows: () => [unlockingWindow, gitWindow],
    emitToWindow: (browserWindow, event, detail) => emitted.push({ window: browserWindow.id, event, detail }),
  });
  const write = (clientToken, extra = {}) => sharing.writeHostsConfig(
    { input: { hosts: [{ ...hosts[0], clientToken }], ...extra } },
    unlockingWindow,
  );
  return { emitted, write };
};

test('an unlock hands the new token to the app\'s other windows', async () => {
  const { emitted, write } = setup('revoked-token');
  await write('renewed-token', { renewedClientTokenServer: SERVER, renewedClientToken: 'renewed-token' });
  assert.deepEqual(emitted, [{
    window: 'git',
    event: 'openchamber:client-token-renewed',
    detail: { apiBaseUrl: SERVER, clientToken: 'renewed-token', owner: 'host:work', isShared: false },
  }]);
});

test('a hosts list saved from an older copy shares nothing, even with a different token', async () => {
  const { emitted, write } = setup('renewed-token');
  await write('revoked-token');
  assert.deepEqual(emitted, []);
});

test('an unlock that stores the token already saved shares nothing', async () => {
  const { emitted, write } = setup('same-token');
  await write('same-token', { renewedClientTokenServer: SERVER, renewedClientToken: 'same-token' });
  assert.deepEqual(emitted, []);
});

test('names the machine the new token belongs to when another one is saved at the same address', async () => {
  const other = { id: 'other', label: 'Other', url: SERVER, clientToken: 'other-token' };
  let hosts = [other, { id: 'work', label: 'Work', url: SERVER, clientToken: 'revoked-token' }];
  const emitted = [];
  const sharing = createClientTokenSharing({
    readLocalServer: () => ({ url: 'http://127.0.0.1:3000', clientToken: 'local-token' }),
    readHostsConfig: () => ({ hosts }),
    writeHostsConfig: async (input) => { hosts = input.hosts; },
    appWindows: () => [{ id: 'git' }],
    emitToWindow: (_window, _event, detail) => emitted.push(detail),
  });
  await sharing.writeHostsConfig({ input: { hosts: [{ ...other, clientToken: 'from an older list' }, { ...hosts[1], clientToken: 'renewed-token' }], renewedClientTokenServer: SERVER, renewedClientToken: 'renewed-token' } }, null);
  assert.deepEqual(emitted, [{ apiBaseUrl: SERVER, clientToken: 'renewed-token', owner: 'host:work', isShared: true }]);
});

test('sends the token of a machine that answered at another address to its own windows', async () => {
  let hosts = [{ id: 'a', url: SERVER, clientToken: 'token-a' }, { id: 'b', url: 'https://b.example', clientToken: 'old-b' }];
  const emitted = [];
  const sharing = createClientTokenSharing({
    readLocalServer: () => ({ url: 'http://127.0.0.1:3000', clientToken: 'local-token' }),
    readHostsConfig: () => ({ hosts }),
    writeHostsConfig: async (input) => { hosts = input.hosts; },
    appWindows: () => [{ id: 'git' }],
    emitToWindow: (_window, _event, detail) => emitted.push(detail),
  });
  await sharing.writeHostsConfig({ input: { hosts: [hosts[0], { ...hosts[1], clientToken: 'new-b' }], renewedClientTokenServer: SERVER, renewedClientToken: 'new-b' } }, null);
  assert.equal(new URL(emitted[0].apiBaseUrl).origin, 'https://b.example');
  assert.deepEqual(emitted.map(({ clientToken, owner, isShared }) => ({ clientToken, owner, isShared })), [{ clientToken: 'new-b', owner: 'host:b', isShared: false }]);
});
