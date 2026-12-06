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
  await write('renewed-token', { renewedClientTokenServer: SERVER });
  assert.deepEqual(emitted, [{
    window: 'git',
    event: 'openchamber:client-token-renewed',
    detail: { apiBaseUrl: SERVER, clientToken: 'renewed-token' },
  }]);
});

test('a hosts list saved from an older copy shares nothing, even with a different token', async () => {
  const { emitted, write } = setup('renewed-token');
  await write('revoked-token');
  assert.deepEqual(emitted, []);
});

test('an unlock that stores the token already saved shares nothing', async () => {
  const { emitted, write } = setup('same-token');
  await write('same-token', { renewedClientTokenServer: SERVER });
  assert.deepEqual(emitted, []);
});
