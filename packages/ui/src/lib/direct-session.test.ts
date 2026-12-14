import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { tryDirectSessionFetch } from './direct-session';
import { useDirectProxyExpiryStore } from './direct-proxy-expiry';
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from './runtime-url';

const originalWindow = globalThis.window;

type DirectInvokeResult = {
  directSession?: boolean;
  active?: boolean;
  hostId?: string;
  error?: string;
  message?: string;
  proxySessionRequired?: boolean;
} | null;

const installWindow = (apiBaseUrl: string, invoke: (command: string) => Promise<DirectInvokeResult>) => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      location: { origin: 'https://app.example', href: 'https://app.example/' },
      __OPENCHAMBER_API_BASE_URL__: apiBaseUrl,
      __OPENCHAMBER_DESKTOP__: { invoke },
    },
  });
};

const fetchThrough = (runtimeBase: string) => tryDirectSessionFetch(
  `${runtimeBase}/api/config`,
  { input: '/api/config', init: {} },
);

describe('direct-session proxy expiry', () => {
  let previousResolver: ReturnType<typeof getRuntimeUrlResolver> | null = null;

  beforeEach(() => {
    previousResolver = getRuntimeUrlResolver();
    useDirectProxyExpiryStore.getState().clear();
  });

  afterEach(() => {
    if (previousResolver) setRuntimeUrlResolver(previousResolver);
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: originalWindow });
    useDirectProxyExpiryStore.getState().clear();
  });

  test('a confirmed proxy refusal records its saved host', async () => {
    const runtimeBase = 'https://direct-a.example/instance';
    configureRuntimeUrlResolver({ apiBaseUrl: runtimeBase });
    installWindow(runtimeBase, async (command) => {
      if (command === 'desktop_direct_session_status') return { directSession: true };
      if (command === 'desktop_direct_fetch_start') {
        return { active: true, hostId: 'host-a', error: 'login-required', proxySessionRequired: true };
      }
      return null;
    });

    await expect(fetchThrough(runtimeBase)).rejects.toThrow('direct-session:login-required');
    expect(useDirectProxyExpiryStore.getState().hostId).toBe('host-a');
  });

  test('an identity refusal without the proxy confirmation leaves the prompt alone', async () => {
    const runtimeBase = 'https://direct-b.example/instance';
    configureRuntimeUrlResolver({ apiBaseUrl: runtimeBase });
    installWindow(runtimeBase, async (command) => {
      if (command === 'desktop_direct_session_status') return { directSession: true };
      if (command === 'desktop_direct_fetch_start') return { active: true, hostId: 'host-a', error: 'login-required' };
      return null;
    });

    await expect(fetchThrough(runtimeBase)).rejects.toThrow('direct-session:login-required');
    expect(useDirectProxyExpiryStore.getState().hostId).toBeNull();
  });

  test('a generic request failure leaves the prompt alone', async () => {
    const runtimeBase = 'https://direct-c.example/instance';
    configureRuntimeUrlResolver({ apiBaseUrl: runtimeBase });
    installWindow(runtimeBase, async (command) => {
      if (command === 'desktop_direct_session_status') return { directSession: true };
      if (command === 'desktop_direct_fetch_start') return { active: true, hostId: 'host-a', error: 'request-failed', message: 'net::ERR_CONNECTION_REFUSED' };
      return null;
    });

    await expect(fetchThrough(runtimeBase)).rejects.toThrow('direct-session:request-failed');
    expect(useDirectProxyExpiryStore.getState().hostId).toBeNull();
  });

  test('a host without the opt-in never starts a request and records nothing', async () => {
    const runtimeBase = 'https://direct-d.example/instance';
    const commands: string[] = [];
    configureRuntimeUrlResolver({ apiBaseUrl: runtimeBase });
    installWindow(runtimeBase, async (command) => {
      commands.push(command);
      if (command === 'desktop_direct_session_status') return { directSession: false };
      return null;
    });

    expect(await fetchThrough(runtimeBase)).toBeNull();
    expect(commands).toEqual(['desktop_direct_session_status']);
    expect(useDirectProxyExpiryStore.getState().hostId).toBeNull();
  });
});
