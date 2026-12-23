import { describe, expect, jest, test } from 'bun:test';
import {
  getRuntimeKey,
  initializeRuntimeEndpoint,
  isSshForwardedRuntime,
  subscribeRuntimeEndpointChanged,
  subscribeRuntimeEndpointWillChange,
  switchRuntimeEndpoint,
} from './runtime-switch';
import { acquireRuntimeUrlAuthToken, clearRuntimeUrlAuthToken, getRuntimeBearerTokenSync, mintGuestFrameUrlAuthToken, refreshRuntimeUrlAuthToken } from './runtime-auth';
import { getRuntimeUrlResolver } from './runtime-url';
import {
  activateRelayTunnel,
  deactivateRelayTunnel,
  getActiveRelayDescriptor,
  getActiveRelayTunnel,
} from './relay/runtime-tunnel';

describe('runtime endpoint switching', () => {
  test('uses the injected SSH forward at boot and replaces it on host switches', () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const previousFetch = globalThis.fetch;
    const forwarded = 'http://127.0.0.1:54000';
    try {
      globalThis.fetch = Object.assign(async () => new Response(null, { status: 404 }), { preconnect: async () => {} });
      const runtimeWindow = { __OPENCHAMBER_API_BASE_URL__: forwarded, dispatchEvent: () => true };
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: runtimeWindow,
      });

      initializeRuntimeEndpoint({ apiBaseUrl: forwarded, runtimeKey: 'host:ssh-1' });
      expect(isSshForwardedRuntime()).toBe(false);
      Object.defineProperty(runtimeWindow, '__OPENCHAMBER_SSH_FORWARD_API_URL__', { value: forwarded });
      expect(isSshForwardedRuntime()).toBe(true);
      switchRuntimeEndpoint({ apiBaseUrl: forwarded, runtimeKey: 'host:ssh-1', sshForwarded: true });
      expect(isSshForwardedRuntime()).toBe(true);
      switchRuntimeEndpoint({ apiBaseUrl: forwarded, runtimeKey: 'host:local-2' });
      expect(isSshForwardedRuntime()).toBe(false);
      switchRuntimeEndpoint({ apiBaseUrl: forwarded, runtimeKey: 'host:ssh-1', sshForwarded: true });
      switchRuntimeEndpoint({ apiBaseUrl: forwarded, runtimeKey: 'host:ssh-1', clientToken: 'new-token' });
      expect(isSshForwardedRuntime()).toBe(true);
    } finally {
      globalThis.fetch = previousFetch;
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });

  test('exposes a credential-free copy of the active relay descriptor', () => {
    const descriptor = {
      relayUrl: 'wss://relay.example.com',
      serverId: 'server-1',
      hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'public-x', y: 'public-y' },
      grant: 'one-time-secret',
    };

    try {
      activateRelayTunnel(descriptor);
      const exposed = getActiveRelayDescriptor();
      expect(exposed).toEqual({
        relayUrl: descriptor.relayUrl,
        serverId: descriptor.serverId,
        hostEncPubJwk: descriptor.hostEncPubJwk,
      });
      expect(exposed).not.toBe(descriptor);
      expect(exposed?.hostEncPubJwk).not.toBe(descriptor.hostEncPubJwk);
    } finally {
      deactivateRelayTunnel();
    }
  });

  test('a new credential keeps the relay tunnel only for the endpoint it already serves', () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const previousFetch = globalThis.fetch;
    const relay = {
      relayUrl: 'wss://relay.example.com',
      serverId: 'server-1',
      hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'public-x', y: 'public-y' },
    };
    const page = 'openchamber-ui://app';
    try {
      globalThis.fetch = Object.assign(async () => new Response(null, { status: 404 }), { preconnect: async () => {} });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent: () => true } });

      switchRuntimeEndpoint({ apiBaseUrl: page, runtimeKey: 'host:relay-1', clientToken: 'revoked', relay });
      const tunnel = getActiveRelayTunnel();
      expect(tunnel).not.toBeNull();

      switchRuntimeEndpoint({ apiBaseUrl: page, runtimeKey: 'host:relay-1', clientToken: 'renewed', keepRelay: true });
      expect(getActiveRelayTunnel()).toBe(tunnel);
      expect(getRuntimeBearerTokenSync()).toBe('renewed');

      switchRuntimeEndpoint({ apiBaseUrl: page, runtimeKey: 'host:other', clientToken: 'renewed', keepRelay: true });
      expect(getActiveRelayTunnel()).toBeNull();

      switchRuntimeEndpoint({ apiBaseUrl: page, runtimeKey: 'host:relay-1', clientToken: 'renewed', relay });
      switchRuntimeEndpoint({ apiBaseUrl: 'http://192.168.1.5:3000', runtimeKey: 'host:relay-1', clientToken: 'renewed', keepRelay: true });
      expect(getActiveRelayTunnel()).toBeNull();

      switchRuntimeEndpoint({ apiBaseUrl: page, runtimeKey: 'host:relay-1', clientToken: 'renewed', relay });
      switchRuntimeEndpoint({ apiBaseUrl: page, runtimeKey: 'host:relay-1', clientToken: 'renewed' });
      expect(getActiveRelayTunnel()).toBeNull();
    } finally {
      deactivateRelayTunnel();
      globalThis.fetch = previousFetch;
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });

  test('notifies listeners before and after mutating the active endpoint', () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const previousFetch = globalThis.fetch;
    const events = new EventTarget();
    const runtimeWindow = {
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      dispatchEvent: events.dispatchEvent.bind(events),
    };

    try {
      globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof fetch;
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: runtimeWindow,
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-a.example', runtimeKey: 'runtime-a' });
      const observed: Array<[string, string, string]> = [];
      const unsubscribeWillChange = subscribeRuntimeEndpointWillChange((detail) => {
        observed.push(['will-change', getRuntimeKey(), detail.previousRuntimeKey]);
      });
      const unsubscribeChanged = subscribeRuntimeEndpointChanged((detail) => {
        observed.push(['changed', getRuntimeKey(), detail.runtimeKey]);
      });

      switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-b.example', runtimeKey: 'runtime-b' });

      expect(observed).toEqual([
        ['will-change', 'runtime-a', 'runtime-a'],
        ['changed', 'runtime-b', 'runtime-b'],
      ]);
      unsubscribeWillChange();
      unsubscribeChanged();
    } finally {
      globalThis.fetch = previousFetch;
      if (previousWindow) {
        Object.defineProperty(globalThis, 'window', previousWindow);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
    }
  });

  test('refreshes URL tokens on the switched host when the Electron preload base is read-only', async () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const previousFetch = globalThis.fetch;
    const remote = 'https://remote.example/chamber';
    const mints: Array<{ url: string; authorization: string | null }> = [];
    let onMint: (() => void) | undefined;
    let release: (() => void) | undefined;

    try {
      jest.useFakeTimers();
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: Object.defineProperty(new EventTarget(), '__OPENCHAMBER_API_BASE_URL__', { value: 'http://127.0.0.1:3000' }),
      });
      globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        mints.push({ url, authorization: new Headers(init?.headers).get('Authorization') });
        onMint?.();
        const issuer = url.startsWith(`${remote}/`) ? 'remote' : 'sidecar';
        return Response.json({ token: `${issuer}-${mints.length}`, expiresAt: Date.now() + 60_000 });
      };

      switchRuntimeEndpoint({ apiBaseUrl: remote, clientToken: 'client-token' });
      await refreshRuntimeUrlAuthToken();

      jest.advanceTimersByTime(61_000);
      await refreshRuntimeUrlAuthToken();
      const socket = new URL(getRuntimeUrlResolver().websocket('/api/dictation/ws'));

      release = acquireRuntimeUrlAuthToken();
      const scheduledMint = new Promise<void>((resolve) => { onMint = resolve; });
      jest.advanceTimersByTime(45_000);
      await scheduledMint;
      // Let the response land before the clock passes the mint's own deadline.
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
      jest.advanceTimersByTime(16_000);
      const scheduledToken = await refreshRuntimeUrlAuthToken();

      expect(mints).toEqual(Array.from({ length: 3 }, () => ({
        url: 'https://remote.example/chamber/auth/url-token',
        authorization: 'Bearer client-token',
      })));
      expect(socket.origin).toBe('wss://remote.example');
      expect(socket.pathname).toBe('/chamber/api/dictation/ws');
      expect(socket.searchParams.get('oc_url_token')).toBe('remote-2');
      expect(scheduledToken).toBe('remote-3');
    } finally {
      release?.();
      jest.useRealTimers();
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      if (previousWindow) {
        Object.defineProperty(globalThis, 'window', previousWindow);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
    }
  });

  test('drops a pending mint and does not carry preload credentials to a new host', async () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const previousFetch = globalThis.fetch;
    const runtimeWindow = Object.defineProperties(new EventTarget(), {
      __OPENCHAMBER_CLIENT_TOKEN__: { value: 'bootstrap-token' },
      __OPENCHAMBER_RUNTIME_HEADERS__: { value: { 'x-host-access': 'bootstrap-header' } },
    });
    const requests: Array<{ url: string; authorization: string | null; hostAccess: string | null }> = [];
    try {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: runtimeWindow });
      globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        requests.push({ url: String(input), authorization: headers.get('Authorization'), hostAccess: headers.get('x-host-access') });
        return Response.json({ token: 'url-token', expiresAt: Date.now() + 60_000 });
      };

      switchRuntimeEndpoint({ apiBaseUrl: 'https://first.example', clientToken: 'first-token' });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://second.example' });
      await refreshRuntimeUrlAuthToken();

      expect(requests).toEqual([
        { url: 'https://second.example/auth/url-token', authorization: null, hostAccess: null },
      ]);
    } finally {
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });

  test('reconnecting to a host renews shared URL auth and keeps pending guest mints', async () => {
    const previousFetch = globalThis.fetch;
    const endpoint = {
      apiBaseUrl: 'https://remote.example',
      runtimeKey: 'host:remote',
    };
    let onGuestRequest: (() => void) | undefined;
    let finishGuestRequest: ((response: Response) => void) | undefined;
    const started = new Promise<void>((resolve) => { onGuestRequest = resolve; });
    let sharedMints = 0;
    try {
      globalThis.fetch = async (input) => {
        if (new URL(String(input)).searchParams.get('scope') === 'guest:test-panel') {
          return new Promise((resolve) => {
            finishGuestRequest = resolve;
            onGuestRequest?.();
          });
        }
        return Response.json({ token: `shared-${++sharedMints}`, expiresAt: Date.now() + 60_000 });
      };
      switchRuntimeEndpoint(endpoint);
      await refreshRuntimeUrlAuthToken();
      const guestMint = mintGuestFrameUrlAuthToken('test-panel');
      await started;

      switchRuntimeEndpoint(endpoint);
      expect(await refreshRuntimeUrlAuthToken()).toBe('shared-2');
      switchRuntimeEndpoint({ ...endpoint, apiBaseUrl: 'https://remote-lan.example' });
      expect(await refreshRuntimeUrlAuthToken()).toBe('shared-3');
      finishGuestRequest?.(Response.json({ token: 'guest-token', expiresAt: Date.now() + 60_000 }));

      expect((await guestMint).token).toBe('guest-token');
    } finally {
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
    }
  });

  test('switching to another runtime aborts a pending guest mint as stale rather than timing out', async () => {
    const previousFetch = globalThis.fetch;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    let aborted = false;
    jest.useFakeTimers();
    try {
      globalThis.fetch = Object.assign(
        (input: RequestInfo | URL, init?: RequestInit) => {
          if (new URL(String(input)).searchParams.get('scope') === 'guest:panel-switch') {
            markStarted();
            return new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                aborted = true;
                reject(init.signal?.reason);
              }, { once: true });
            });
          }
          return Promise.resolve(Response.json({ token: 'shared-tok', expiresAt: Date.now() + 60_000 }));
        },
        { preconnect: async () => {} },
      );

      switchRuntimeEndpoint({ apiBaseUrl: 'https://host-a.example', runtimeKey: 'host:a' });
      const guestMint = mintGuestFrameUrlAuthToken('panel-switch').then(() => null, (error) => error);
      await started;

      switchRuntimeEndpoint({ apiBaseUrl: 'https://host-b.example', runtimeKey: 'host:b' });
      jest.advanceTimersByTime(8_000);
      const error = await guestMint;

      expect(aborted).toBe(true);
      expect(error).toBeInstanceOf(Error);
      if (error instanceof Error) {
        expect(error.message).toContain('stale');
      }
    } finally {
      jest.useRealTimers();
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
    }
  });
});
