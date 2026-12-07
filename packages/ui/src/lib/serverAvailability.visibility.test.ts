import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import { useConfigStore } from '@/stores/useConfigStore';
import { checkServerAvailability, startServerAvailabilityWatch, useServerAvailabilityStore } from './serverAvailability';

const checkSettled = async () => {
  for (let tick = 0; tick < 50; tick += 1) await Promise.resolve();
};

describe('coming back to the app with the connection down', () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const turn = (visibilityState: 'hidden' | 'visible') => {
    page.visibilityState = visibilityState;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const unavailable = () => useServerAvailabilityStore.getState().unavailable;
  let stopWatch = () => {};
  let fetchSpy: ReturnType<typeof spyOn>;
  const unreachable = () => Promise.reject(new TypeError('Failed to fetch'));
  let respond: () => Promise<Response> = unreachable;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: page });
    page.visibilityState = 'visible';
    jest.useFakeTimers();
    respond = unreachable;
    fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(() => respond());
    useConfigStore.setState({ isConnected: false, hasEverConnected: true });
    useServerAvailabilityStore.setState({ unavailable: null, checking: false });
    stopWatch = startServerAvailabilityWatch();
  });

  afterEach(() => {
    stopWatch();
    useConfigStore.setState({ isConnected: true });
    fetchSpy.mockRestore();
    jest.useRealTimers();
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  });

  test('leaves the connection its grace period before blaming the server', async () => {
    turn('hidden');
    jest.advanceTimersByTime(60_000);
    turn('visible');
    jest.advanceTimersByTime(5_900);
    await checkSettled();
    expect(unavailable()).toBeNull();
    jest.advanceTimersByTime(200);
    await checkSettled();
    expect(unavailable()).toBe('server');
  });

  test('ignores the answer to a check that was still running when the app was left', async () => {
    let fail = () => {};
    respond = () => new Promise((_, reject) => { fail = () => reject(new TypeError('Failed to fetch')); });
    const check = checkServerAvailability();
    turn('hidden');
    turn('visible');
    await checkSettled();
    fail();
    await check;
    expect(unavailable()).toBeNull();
  });

  for (const leftRunning of [false, true]) test(`checks at once when the screen was already showing${leftRunning ? ' and a check was still running' : ''}`, async () => {
    useServerAvailabilityStore.setState({ unavailable: 'server' });
    respond = async () => Response.json({ isOpenCodeReady: true });
    const left = leftRunning ? checkServerAvailability() : null;
    turn('hidden');
    turn('visible');
    jest.advanceTimersByTime(1);
    await left;
    jest.advanceTimersByTime(1);
    await checkSettled();
    expect(unavailable()).toBeNull();
  });
});
