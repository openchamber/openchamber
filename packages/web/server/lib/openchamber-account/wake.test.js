import { afterEach, describe, expect, it, vi } from 'vitest';

import { RELAY_IDLE_RETIRE_MS, WAKE_CHECK_MS, createRelayWake } from './wake.js';

const fakeRelay = () => {
  const relay = { clients: 0, getStatus: vi.fn(async () => ({ connectedClients: relay.clients })), reconcile: vi.fn(async () => {}) };
  return relay;
};

const advance = async (ms) => {
  await vi.advanceTimersByTimeAsync(ms);
};

afterEach(() => {
  vi.useRealTimers();
});

describe('relay wake window', () => {
  it('runs no timers until a window opens', () => {
    vi.useFakeTimers();
    const relay = fakeRelay();
    const wake = createRelayWake({ relay, onWake: () => {} });
    expect(wake.active()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(relay.reconcile).not.toHaveBeenCalled();
  });

  it('retires five idle minutes after the notice when nobody connects', async () => {
    vi.useFakeTimers();
    const relay = fakeRelay();
    const onWake = vi.fn();
    const wake = createRelayWake({ relay, onWake });
    wake.open();
    expect(wake.active()).toBe(true);
    expect(relay.reconcile).toHaveBeenCalledTimes(1);
    expect(onWake).toHaveBeenCalledTimes(1);
    await advance(RELAY_IDLE_RETIRE_MS - WAKE_CHECK_MS);
    expect(wake.active()).toBe(true);
    await advance(WAKE_CHECK_MS);
    expect(wake.active()).toBe(false);
    expect(relay.reconcile).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stays open while clients are connected and retires five minutes after the last one leaves', async () => {
    vi.useFakeTimers();
    const relay = fakeRelay();
    const wake = createRelayWake({ relay, onWake: () => {} });
    wake.open();
    relay.clients = 1;
    await advance(RELAY_IDLE_RETIRE_MS * 3);
    expect(wake.active()).toBe(true);
    relay.clients = 0;
    await advance(RELAY_IDLE_RETIRE_MS - WAKE_CHECK_MS);
    expect(wake.active()).toBe(true);
    await advance(WAKE_CHECK_MS);
    expect(wake.active()).toBe(false);
  });

  it('extends the window on a new notice', async () => {
    vi.useFakeTimers();
    const relay = fakeRelay();
    const wake = createRelayWake({ relay, onWake: () => {} });
    wake.open();
    await advance(RELAY_IDLE_RETIRE_MS - WAKE_CHECK_MS);
    wake.open();
    await advance(RELAY_IDLE_RETIRE_MS - WAKE_CHECK_MS);
    expect(wake.active()).toBe(true);
    await advance(WAKE_CHECK_MS);
    expect(wake.active()).toBe(false);
  });
});
