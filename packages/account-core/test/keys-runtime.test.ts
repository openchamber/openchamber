import { describe, expect, test } from 'bun:test';

import { createKeysApi } from '../src/keys/keys-api.ts';
import { createAccountKeysRuntime, type AccountKeysChangedEvent } from '../src/keys/runtime.ts';
import type { AccountKeyStore } from '../src/keys/contracts.ts';

const store: AccountKeyStore = {
  read: async () => null,
  write: async () => undefined,
  deviceKeys: async () => null,
  remove: async () => undefined,
};

describe('account keys runtime', () => {
  test('a change listener that reads status() settles instead of recursing', async () => {
    let requests = 0;
    const events: AccountKeysChangedEvent[] = [];
    const statuses: unknown[] = [];
    const runtime = createAccountKeysRuntime({
      storeFor: () => store,
      forgetAccount: async () => undefined,
      credentials: () => [{ accountId: 'acc_one', apiUrl: 'https://api.invalid', token: 'token', deviceId: 'dev_one' }],
      openChannel: () => () => undefined,
      broadcast: (event) => {
        events.push(event);
        statuses.push(runtime.status());
      },
      fetchImpl: Object.assign(async () => {
        requests += 1;
        return new Response('{}', { status: 503 });
      }, { preconnect: fetch.preconnect }),
      logger: { warn: () => undefined, info: () => undefined },
      timers: { after: () => () => undefined, every: () => () => undefined },
    });
    runtime.start();
    await Bun.sleep(50);
    runtime.status();
    runtime.accountsChanged();
    runtime.stop();

    expect(events.length).toBeLessThan(5);
    expect(requests).toBe(1);
    expect(events.at(-1)?.properties.accounts[0]?.keys).toBe('offline');
  });
});

test('a connection lost inside a good answer is offline, and a broken error body keeps its status', async () => {
  let status = 200;
  const lost = () => new ReadableStream({ start: (controller) => controller.error(new TypeError('terminated')) });
  const api = createKeysApi({
    baseUrl: 'https://api.invalid',
    token: async () => 'token',
    fetchImpl: Object.assign(async () => new Response(lost(), { status }), { preconnect: fetch.preconnect }),
  });
  await expect(api.status()).rejects.toMatchObject({ code: 'offline' });
  status = 401;
  await expect(api.status()).rejects.toMatchObject({ code: 'unauthorized', status: 401 });
});
