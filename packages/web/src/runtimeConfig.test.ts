import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('@openchamber/ui/lib/runtime-auth', () => ({
  getRuntimeBearerTokenSync: vi.fn(() => ''),
  getRuntimeExtraHeadersSync: vi.fn(() => ({})),
  refreshLocalRuntimeUrlAuthToken: vi.fn(() => Promise.resolve()),
  refreshRuntimeUrlAuthToken: vi.fn(() => Promise.resolve()),
  setRuntimeAuthEndpoint: vi.fn(),
  setRuntimeBearerToken: vi.fn(),
  setRuntimeExtraHeaders: vi.fn(),
}));
vi.mock('@openchamber/ui/lib/runtime-fetch', () => ({ installRuntimeFetchBridge: vi.fn() }));
const runtimeChangeSubscribers: Array<(detail: { runtimeKey: string; privateRelay?: boolean }) => void> = [];
vi.mock('@openchamber/ui/lib/runtime-switch', () => ({
  getRuntimeApiBaseUrl: vi.fn(() => ''),
  getRuntimeKey: vi.fn(() => 'local'),
  initializeRuntimeEndpoint: vi.fn(),
  switchRuntimeEndpoint: vi.fn(),
  subscribeRuntimeEndpointChanged: vi.fn((callback: (detail: { runtimeKey: string }) => void) => {
    runtimeChangeSubscribers.push(callback);
    return () => {};
  }),
}));
vi.mock('@openchamber/ui/lib/desktopRelayRestore', () => ({ restoreDesktopRelayRuntime: vi.fn(() => Promise.resolve()) }));
vi.mock('@openchamber/ui/lib/runtime-url', () => ({ configureRuntimeUrlResolver: vi.fn(() => ({})) }));
vi.mock('@openchamber/ui/lib/opencode/client', () => ({ opencodeClient: { reconnectToRuntimeBaseUrl: vi.fn() } }));
vi.mock('./api', () => ({ createWebAPIs: vi.fn() }));

import { refreshRuntimeUrlAuthToken, setRuntimeAuthEndpoint } from '@openchamber/ui/lib/runtime-auth';
import { initializeRuntimeEndpoint } from '@openchamber/ui/lib/runtime-switch';
import { restoreDesktopRelayRuntime } from '@openchamber/ui/lib/desktopRelayRestore';
import { createConfiguredWebAPIs, readRuntimeBootstrapConfig } from './runtimeConfig';

const originalWindow = globalThis.window;

const installWindow = (value: Record<string, unknown>) => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value,
  });
};

const makeWindow = (search = ''): Record<string, unknown> => {
  const value: Record<string, unknown> = {
    location: { origin: 'openchamber-ui://app', search },
    setTimeout: vi.fn(() => 1),
  };
  value.parent = value;
  return value;
};

beforeEach(() => {
  vi.clearAllMocks();
  runtimeChangeSubscribers.length = 0;
  installWindow(makeWindow());
});

afterAll(() => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: originalWindow,
  });
});

describe('readRuntimeBootstrapConfig', () => {
  test('reads the runtime injected into the current window', () => {
    const current = makeWindow();
    current.__OPENCHAMBER_API_BASE_URL__ = ' https://remote.example.com ';
    current.__OPENCHAMBER_CLIENT_TOKEN__ = ' remote-token ';
    current.__OPENCHAMBER_LOCAL_ORIGIN__ = ' http://127.0.0.1:3000 ';
    current.__OPENCHAMBER_RUNTIME_HEADERS__ = { 'x-openchamber-relay': 'relay-value' };
    current.__OPENCHAMBER_RELAY_HOST_ID__ = ' remote-host ';
    installWindow(current);

    expect(readRuntimeBootstrapConfig()).toEqual({
      apiBaseUrl: 'https://remote.example.com',
      clientToken: 'remote-token',
      localOrigin: 'http://127.0.0.1:3000',
      runtimeHeaders: { 'x-openchamber-relay': 'relay-value' },
      relayHostId: 'remote-host',
      explicitRuntime: false,
      runtimeKey: '',
    });
  });

  test('does not read runtime credentials directly from a parent window', () => {
    const parent = makeWindow();
    parent.__OPENCHAMBER_API_BASE_URL__ = 'https://remote.example.com';
    parent.__OPENCHAMBER_CLIENT_TOKEN__ = 'remote-token';
    const child = makeWindow();
    child.parent = parent;
    installWindow(child);

    expect(readRuntimeBootstrapConfig()).toEqual({
      apiBaseUrl: '',
      clientToken: '',
      localOrigin: '',
      runtimeHeaders: undefined,
      relayHostId: '',
      explicitRuntime: false,
      runtimeKey: '',
    });
  });
});

describe('createConfiguredWebAPIs', () => {
  test('uses the configured desktop host id across changing SSH tunnel URLs', () => {
    const current = makeWindow();
    current.__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__ = {
      target: 'remote',
      status: 'ok',
      hostId: 'ssh-castle',
      url: 'http://127.0.0.1:62545',
      localAvailable: true,
    };
    current.__OPENCHAMBER_API_BASE_URL__ = 'http://127.0.0.1:62545';
    current.__OPENCHAMBER_LOCAL_ORIGIN__ = 'http://127.0.0.1:3901';
    installWindow(current);

    createConfiguredWebAPIs();

    expect(initializeRuntimeEndpoint).toHaveBeenCalledWith({
      apiBaseUrl: 'http://127.0.0.1:62545',
      runtimeKey: 'host:ssh-castle',
    });
  });

  test('a window opened for an explicit instance keeps its runtime instead of the default host', () => {
    const current = makeWindow();
    current.__OPENCHAMBER_API_BASE_URL__ = 'http://127.0.0.1:3901';
    current.__OPENCHAMBER_LOCAL_ORIGIN__ = 'http://127.0.0.1:3901';
    current.__OPENCHAMBER_EXPLICIT_RUNTIME__ = true;
    installWindow(current);

    createConfiguredWebAPIs();

    expect(restoreDesktopRelayRuntime).not.toHaveBeenCalled();
  });

  test('a relay-capable explicit window still restores through its injected host id without refreshing URL auth against local', () => {
    const current = makeWindow();
    current.__OPENCHAMBER_API_BASE_URL__ = 'http://127.0.0.1:3901';
    current.__OPENCHAMBER_LOCAL_ORIGIN__ = 'http://127.0.0.1:3901';
    current.__OPENCHAMBER_CLIENT_TOKEN__ = 'paired-secret';
    current.__OPENCHAMBER_RUNTIME_HEADERS__ = { 'X-Paired': 'secret' };
    current.__OPENCHAMBER_RELAY_HOST_ID__ = 'relay-host';
    current.__OPENCHAMBER_EXPLICIT_RUNTIME__ = true;
    installWindow(current);

    createConfiguredWebAPIs();

    expect(setRuntimeAuthEndpoint).toHaveBeenCalledWith({
      apiBaseUrl: '',
      clientToken: '',
      requestHeaders: {},
      runtimeChanged: false,
      relayPending: true,
    });
    expect(refreshRuntimeUrlAuthToken).not.toHaveBeenCalled();
    expect(restoreDesktopRelayRuntime).toHaveBeenCalledWith('relay-host', { reconnectActive: true });
  });

  test('the main window still restores the default host', () => {
    const current = makeWindow();
    current.__OPENCHAMBER_API_BASE_URL__ = 'http://127.0.0.1:3901';
    current.__OPENCHAMBER_LOCAL_ORIGIN__ = 'http://127.0.0.1:3901';
    installWindow(current);

    createConfiguredWebAPIs();

    expect(restoreDesktopRelayRuntime).toHaveBeenCalledWith();
  });

  test('rehydrates the window-specific runtime identity with its endpoint', () => {
    const current = makeWindow();
    current.__OPENCHAMBER_API_BASE_URL__ = 'https://old.example';
    current.__OPENCHAMBER_RUNTIME_KEY__ = 'host:old';
    current.__OPENCHAMBER_RUNTIME_HEADERS__ = { 'X-Old': 'old-secret' };
    current.__OPENCHAMBER_WINDOW_RUNTIME__ = {
      apiBaseUrl: 'https://switched.example/prefix',
      clientToken: '',
      requestHeaders: {},
      localOrigin: '',
      relayHostId: '',
      runtimeKey: 'host:switched',
      explicitRuntime: true,
    };
    installWindow(current);

    createConfiguredWebAPIs();

    expect(initializeRuntimeEndpoint).toHaveBeenCalledWith({
      apiBaseUrl: 'https://switched.example/prefix',
      runtimeKey: 'host:switched',
    });
    // Naming the endpoint is what stops the fallback to the injected headers of the old server.
    expect(setRuntimeAuthEndpoint).toHaveBeenCalledWith({
      apiBaseUrl: 'https://switched.example/prefix', clientToken: '', requestHeaders: {}, runtimeChanged: false,
    });
    expect(restoreDesktopRelayRuntime).not.toHaveBeenCalled();
  });

  test('reports the runtime key and transport to the desktop shell', () => {
    const invoke = vi.fn(() => Promise.resolve());
    const current = makeWindow();
    current.__OPENCHAMBER_API_BASE_URL__ = 'http://127.0.0.1:3901';
    current.__OPENCHAMBER_LOCAL_ORIGIN__ = 'http://127.0.0.1:3902';
    current.__OPENCHAMBER_DESKTOP__ = { invoke };
    installWindow(current);

    createConfiguredWebAPIs();

    expect(invoke).toHaveBeenCalledWith('desktop_set_window_runtime_key', { runtimeKey: 'local', privateRelay: false });
    runtimeChangeSubscribers.at(-1)?.({ runtimeKey: 'host:abc123', privateRelay: true });
    expect(invoke).toHaveBeenLastCalledWith('desktop_set_window_runtime_key', { runtimeKey: 'host:abc123', privateRelay: true });
    runtimeChangeSubscribers.at(-1)?.({ runtimeKey: 'host:abc123', privateRelay: false });
    expect(invoke).toHaveBeenLastCalledWith('desktop_set_window_runtime_key', { runtimeKey: 'host:abc123', privateRelay: false });
  });

  test('skips the runtime key report when the desktop bridge is absent', () => {
    const current = makeWindow();
    current.__OPENCHAMBER_API_BASE_URL__ = 'http://127.0.0.1:3901';
    current.__OPENCHAMBER_LOCAL_ORIGIN__ = 'http://127.0.0.1:3902';
    installWindow(current);

    expect(() => createConfiguredWebAPIs()).not.toThrow();
  });
});
