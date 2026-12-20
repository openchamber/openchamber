import { afterEach, beforeEach, describe, jest, test } from 'bun:test';
import { exportPublicKeyJwk, generateEcdhKeyPair } from './crypto';
import { createHostHandshake } from './handshake';
import { createRelayTunnelClient, type RelayTunnelClient, type TunnelWireSocket } from './tunnel-client';

describe('reopening the app after attempts failed in the background', () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const originals = (['window', 'document'] as const).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  let client: RelayTunnelClient;
  let hostKeys: CryptoKeyPair;
  let hello = '';
  let dial: (wire: TunnelWireSocket) => void = () => {};
  let dialed = Promise.resolve<TunnelWireSocket | null>(null);

  const expectDial = () => {
    dialed = new Promise((resolve) => { dial = resolve; });
  };
  const nextAttempt = async () => {
    const wire = await dialed;
    expectDial();
    return wire;
  };
  const failNextAttempt = async () => (await nextAttempt())?.onclose?.({ code: 1006, reason: '' });
  const reopen = () => {
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(async () => {
    for (const [name] of originals) Object.defineProperty(globalThis, name, { configurable: true, value: page });
    page.visibilityState = 'hidden';
    expectDial();
    hostKeys = await generateEcdhKeyPair();
    const hostEncPubJwk = await exportPublicKeyJwk(hostKeys.publicKey);
    jest.useFakeTimers();
    client = createRelayTunnelClient({
      relayUrl: 'wss://relay.invalid/ws',
      serverId: 'server',
      hostEncPubJwk,
      createWireSocket: () => {
        const wire: TunnelWireSocket = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, send: (data) => { hello = String(data); }, close() {} };
        dial(wire);
        return wire;
      },
    });
    for (let failure = 0; failure < 8; failure += 1) {
      await failNextAttempt();
      jest.advanceTimersByTime(60_000);
    }
  });

  afterEach(() => {
    client.close();
    jest.useRealTimers();
    for (const [name, original] of originals) {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  test('a first attempt that fails is retried after 1 s', async () => {
    await failNextAttempt();
    reopen();
    await failNextAttempt();
    jest.advanceTimersByTime(1_000);
    await nextAttempt();
  });

  test('an attempt that was already running and fails is retried after 1 s', async () => {
    const running = await nextAttempt();
    reopen();
    running?.onclose?.({ code: 1006, reason: '' });
    jest.advanceTimersByTime(1_000);
    await nextAttempt();
  });

  test('a connection that closes while its handshake finishes is retried at once', async () => {
    const running = await nextAttempt();
    running?.onopen?.();
    const hostReply = () => createHostHandshake(hostKeys.privateKey).handleText(hello);
    const reply = await hostReply();
    running?.onmessage?.({ data: 'replyText' in reply ? reply.replyText : '' });
    await Promise.resolve();
    running?.onclose?.({ code: 1006, reason: '' });
    for (let turn = 0; turn < 5; turn += 1) await hostReply();
    reopen();
    await nextAttempt();
  });
});
