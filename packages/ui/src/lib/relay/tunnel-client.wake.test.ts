import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { isNativeAppActive, setNativeAppActive } from '../appActivity';
import { exportPublicKeyJwk, generateEcdhKeyPair } from './crypto';
import { createHostHandshake } from './handshake';
import { RelayCloseCode } from './protocol';
import { createRelayTunnelClient, type RelayTunnelClient, type TunnelWireSocket } from './tunnel-client';

describe('reopening the app after attempts failed in the background', () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const network = { onLine: true };
  const originals = (['window', 'document', 'navigator'] as const).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  let client: RelayTunnelClient;
  let hostKeys: CryptoKeyPair;
  let nativeBefore: boolean | null;
  let hello = '';
  let attempts = 0;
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
  const nativeResume = () => {
    setNativeAppActive(true);
    page.dispatchEvent(new Event('openchamber:system-resume'));
  };

  beforeEach(async () => {
    for (const [name] of originals) Object.defineProperty(globalThis, name, { configurable: true, value: name === 'navigator' ? network : page });
    nativeBefore = isNativeAppActive();
    setNativeAppActive(null);
    page.visibilityState = 'hidden';
    network.onLine = true;
    attempts = 0;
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
        attempts += 1;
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
    setNativeAppActive(nativeBefore);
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

  test('native resume wakes a pending retry while WebKit still reports hidden', async () => {
    await failNextAttempt();
    const before = attempts;
    nativeResume();
    expect(page.visibilityState).toBe('hidden');
    await nextAttempt();
    expect(attempts).toBe(before + 1);
  }, 1_500);

  test('an attempt that fails after native resume uses the foreground retry delay', async () => {
    const running = await nextAttempt();
    nativeResume();
    running?.onclose?.({ code: 1006, reason: '' });
    const before = attempts;
    jest.advanceTimersByTime(999);
    expect(attempts).toBe(before);
    jest.advanceTimersByTime(1);
    await nextAttempt();
    expect(attempts).toBe(before + 1);
  }, 1_500);

  test('native resume revives a terminal refusal while WebKit still reports hidden', async () => {
    const running = await nextAttempt();
    running?.onclose?.({ code: RelayCloseCode.AuthFailed, reason: '' });
    const before = attempts;
    nativeResume();
    await nextAttempt();
    expect(attempts).toBe(before + 1);
  }, 1_500);

  test('a native resume event while the native app is still inactive does not reset backoff', async () => {
    await failNextAttempt();
    const before = attempts;
    setNativeAppActive(false);
    page.dispatchEvent(new Event('openchamber:system-resume'));
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    jest.advanceTimersByTime(59_999);
    expect(attempts).toBe(before);
    jest.advanceTimersByTime(1);
    await nextAttempt();
    expect(attempts).toBe(before + 1);
  }, 1_500);

  test('iOS resume before native activity wakes when native state becomes active and WebKit stays hidden', async () => {
    await failNextAttempt();
    const before = attempts;
    setNativeAppActive(false);
    page.dispatchEvent(new Event('openchamber:system-resume'));
    expect(attempts).toBe(before);
    setNativeAppActive(true);
    expect(page.visibilityState).toBe('hidden');
    await nextAttempt();
    expect(attempts).toBe(before + 1);
  }, 1_500);

  test('iOS visible while native activity is still inactive wakes when native state becomes active', async () => {
    await failNextAttempt();
    const before = attempts;
    setNativeAppActive(false);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(attempts).toBe(before);
    setNativeAppActive(true);
    await nextAttempt();
    expect(attempts).toBe(before + 1);
  }, 1_500);

  test('native resume waits for online when the network is offline', async () => {
    await failNextAttempt();
    const before = attempts;
    network.onLine = false;
    nativeResume();
    jest.advanceTimersByTime(59_999);
    expect(attempts).toBe(before);
    network.onLine = true;
    page.dispatchEvent(new Event('online'));
    await nextAttempt();
    expect(attempts).toBe(before + 1);
  }, 1_500);
});
