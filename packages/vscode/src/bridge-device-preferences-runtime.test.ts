import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { VSCodeDevicePreferences } from '../../ui/src/lib/vscodeDevicePreferences';
import type { BridgeRequest } from './bridge';
import { handleDevicePreferencesBridgeMessage } from './bridge-device-preferences-runtime';

const createHost = () => {
  const state = new Map<string, VSCodeDevicePreferences>();
  const broadcasts: VSCodeDevicePreferences[] = [];
  const context = {
    globalState: {
      get: (key: string) => state.get(key),
      update: async (key: string, value: VSCodeDevicePreferences) => { state.set(key, value); },
    },
  };
  const send = (type: string, payload?: BridgeRequest['payload']) => handleDevicePreferencesBridgeMessage(
    { id: '1', type, payload },
    context,
    { broadcast: async (changes) => { broadcasts.push(changes); } },
  );
  return { send, broadcasts };
};

const get = 'api:vscode/device-preferences:get';
const save = 'api:vscode/device-preferences:save';

describe('device preferences bridge', () => {
  test('keeps every saved key and broadcasts only the change', async () => {
    const { send, broadcasts } = createHost();
    assert.deepEqual((await send(get))?.data, {});

    await Promise.all([
      send(save, { animatedActivityIndicators: true }),
      send(save, { questionsInChat: true }),
    ]);

    assert.deepEqual((await send(get))?.data, { animatedActivityIndicators: true, questionsInChat: true });
    assert.deepEqual(broadcasts, [{ animatedActivityIndicators: true }, { questionsInChat: true }]);
  });

  test('refuses a value of the wrong type and stores nothing', async () => {
    const { send, broadcasts } = createHost();

    assert.equal((await send(save, { animatedActivityIndicators: 'yes' }))?.success, false);

    assert.deepEqual((await send(get))?.data, {});
    assert.deepEqual(broadcasts, []);
  });

  test('leaves other messages to the next handler', async () => {
    assert.equal(await createHost().send('api:config/settings:get'), null);
  });
});
