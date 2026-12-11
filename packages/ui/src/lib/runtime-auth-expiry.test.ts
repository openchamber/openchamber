import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { useAuthSessionStore } from './runtime-auth-expiry';
import { runtimeFetch } from './runtime-fetch';
import { getRuntimeKey, switchRuntimeEndpoint } from './runtime-switch';
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from './runtime-url';

const previous = getRuntimeUrlResolver();
// Each case starts past the 15 s gap between two auth probes.
let clock = Date.now();
let restoreClock = () => {};
beforeEach(() => {
  configureRuntimeUrlResolver({ apiBaseUrl: 'https://first.test' });
  useAuthSessionStore.setState({ state: 'ok' });
  clock += 60_000;
  const now = spyOn(Date, 'now');
  now.mockReturnValue(clock);
  restoreClock = () => now.mockRestore();
});
afterEach(() => {
  restoreClock();
  switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
  setRuntimeUrlResolver(previous);
});

const held = () => {
  let release: () => void = () => {};
  const released = new Promise<void>((resolve) => { release = resolve; });
  let reached: () => void = () => {};
  const reachedPromise = new Promise<void>((resolve) => { reached = resolve; });
  return { release, released, reached, reachedPromise };
};

const settle = async () => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

test('a 401 from the first server that answers after a switch starts no auth probe on the other server', async () => {
  const request = held();
  const calls: string[] = [];
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    calls.push(`${url.origin}${url.pathname}`);
    if (url.pathname !== '/api/config') return new Response('{}', { status: 200 });
    request.reached();
    await request.released;
    return new Response('{}', { status: 401 });
  });
  try {
    const pending = runtimeFetch('/api/config');
    await request.reachedPromise;
    switchRuntimeEndpoint({ apiBaseUrl: 'https://second.test', runtimeKey: 'server:second', clientToken: null });
    request.release();
    expect((await pending).status).toBe(401);
    await settle();
    expect(calls.filter((call) => call.includes('/auth/session'))).toEqual([]);
    expect(useAuthSessionStore.getState().state).toBe('ok');
  } finally {
    request.release();
    fetch.mockRestore();
  }
});

const probeCases = [
  { name: 'an auth probe answered after a switch to another server publishes nothing', switches: ['second'], state: 'ok' },
  { name: 'an auth probe answered after a switch away and back publishes nothing', switches: ['second', 'first'], state: 'ok' },
  { name: 'an auth probe answered without a switch marks the session expired', switches: [], state: 'expired' },
] as const;
for (const { name, switches, state } of probeCases) test(name, async () => {
  const probe = held();
  const homeKey = getRuntimeKey();
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname !== '/auth/session') return new Response('{}', { status: 401 });
    probe.reached();
    await probe.released;
    return new Response('{}', { status: 401 });
  });
  try {
    await runtimeFetch('/api/config');
    await probe.reachedPromise;
    for (const server of switches) {
      switchRuntimeEndpoint(server === 'first'
        ? { apiBaseUrl: 'https://first.test', runtimeKey: homeKey, clientToken: null }
        : { apiBaseUrl: 'https://second.test', runtimeKey: 'server:second', clientToken: null });
    }
    probe.release();
    await settle();
    expect(useAuthSessionStore.getState().state).toBe(state);
  } finally {
    probe.release();
    fetch.mockRestore();
  }
});

test('a 401 on the new server while the first server\'s auth probe is still out confirms the expiry there', async () => {
  const firstProbe = held();
  const probes: string[] = [];
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname !== '/auth/session') return new Response('{}', { status: 401 });
    probes.push(url.origin);
    if (url.origin === 'https://first.test') {
      firstProbe.reached();
      await firstProbe.released;
    }
    return new Response('{}', { status: 401 });
  });
  try {
    await runtimeFetch('/api/config');
    await firstProbe.reachedPromise;
    switchRuntimeEndpoint({ apiBaseUrl: 'https://second.test', runtimeKey: 'server:second', clientToken: null });
    await runtimeFetch('/api/config');
    await settle();
    expect(probes).toEqual(['https://first.test', 'https://second.test']);
    expect(useAuthSessionStore.getState().state).toBe('expired');
  } finally {
    firstProbe.release();
    fetch.mockRestore();
  }
});
