import { describe, expect, jest, test } from 'bun:test';
import { adoptRelayTunnel, deactivateRelayTunnel } from './relay/runtime-tunnel';
import type { RelayTunnelClient } from './relay/tunnel-client';
import {
  buildRuntimeAuthHeaders,
  clearRuntimeAuthCredentialProvider,
  clearRuntimeUrlAuthToken,
  getLocalRuntimeUrlAuthTokenSync,
  getRuntimeBearerTokenSync,
  hasSameOriginTunnelSession,
  mintGuestFrameUrlAuthToken,
  refreshLocalRuntimeUrlAuthToken,
  refreshRuntimeUrlAuthToken,
  setLocalRuntimeUrlAuthToken,
  setRuntimeAuthCredentialProvider,
  setRuntimeBearerToken,
  setRuntimeExtraHeaders,
  setRuntimeUrlAuthToken,
} from './runtime-auth';
import { createRuntimeUrlResolver } from './runtime-url';

const stubFetch = (
  impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): typeof fetch => Object.assign(impl, { preconnect: async () => {} });

const createStalledJsonResponse = (onJsonRead: () => void): Response => {
  const response = new Response(
    new ReadableStream({ start() {} }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
  const originalJson = response.json.bind(response);
  response.json = () => {
    onJsonRead();
    return originalJson();
  };
  return response;
};

describe('runtime auth headers', () => {
  test('confirms only a same-origin authenticated tunnel session without forwarding runtime headers', async () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const previousFetch = globalThis.fetch;
    let requestUrl = '';
    let requestInit: RequestInit | undefined;
    let scope = 'tunnel';
    let fetchCalls = 0;
    try {
      setRuntimeExtraHeaders(null);
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { location: { origin: 'https://host.example', href: 'https://host.example/' } },
      });
      globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        fetchCalls += 1;
        requestUrl = String(input);
        requestInit = init;
        return new Response(JSON.stringify({ authenticated: true, scope }), { status: 200 });
      };

      expect(await hasSameOriginTunnelSession('https://host.example/auth/session')).toBe(true);
      expect(requestUrl).toBe('https://host.example/auth/session');
      expect(requestInit?.credentials).toBe('same-origin');
      expect(requestInit?.mode).toBe('same-origin');
      expect(requestInit?.redirect).toBe('error');
      expect(requestInit?.headers).toBeUndefined();

      setRuntimeBearerToken('test-token');
      expect(await hasSameOriginTunnelSession('https://host.example/auth/session')).toBe(false);
      clearRuntimeAuthCredentialProvider();
      setRuntimeExtraHeaders({ 'x-runtime-test': 'enabled' });
      expect(await hasSameOriginTunnelSession('https://host.example/auth/session')).toBe(false);
      setRuntimeExtraHeaders(null);

      scope = 'user';
      expect(await hasSameOriginTunnelSession('https://host.example/auth/session')).toBe(false);
      expect(await hasSameOriginTunnelSession('https://other.example/auth/session')).toBe(false);
      expect(fetchCalls).toBe(2);
    } finally {
      globalThis.fetch = previousFetch;
      setRuntimeExtraHeaders(null);
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });

  test('does not add authorization by default', async () => {
    clearRuntimeAuthCredentialProvider();
    const headers = await buildRuntimeAuthHeaders({ Accept: 'application/json' });

    expect(headers.get('Accept')).toBe('application/json');
    expect(headers.has('Authorization')).toBe(false);
  });

  test('abandons a stalled tunnel status read so normal terminal auth can continue', async () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const previousFetch = globalThis.fetch;
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: new URL('https://host.example/') } });
    let aborted = false;
    try {
      globalThis.fetch = (_input, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => { aborted = true; reject(init.signal?.reason); }, { once: true });
      });
      expect(await hasSameOriginTunnelSession('/auth/session')).toBe(false);
      expect(aborted).toBe(true);
    } finally {
      globalThis.fetch = previousFetch;
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });

  test('adds bearer token when configured', async () => {
    try {
      setRuntimeBearerToken('token-123');
      const headers = await buildRuntimeAuthHeaders();

      expect(headers.get('Authorization')).toBe('Bearer token-123');
    } finally {
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('preserves explicit authorization header', async () => {
    try {
      setRuntimeAuthCredentialProvider(() => ({ type: 'bearer', token: 'runtime-token' }));
      const headers = await buildRuntimeAuthHeaders({ Authorization: 'Bearer explicit-token' });

      expect(headers.get('Authorization')).toBe('Bearer explicit-token');
    } finally {
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('falls back to injected desktop client token', async () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    try {
      clearRuntimeAuthCredentialProvider();
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { __OPENCHAMBER_CLIENT_TOKEN__: ' injected-token ' },
      });

      expect(getRuntimeBearerTokenSync()).toBe('injected-token');

      const headers = await buildRuntimeAuthHeaders();
      expect(headers.get('Authorization')).toBe('Bearer injected-token');
    } finally {
      clearRuntimeAuthCredentialProvider();
      if (previousWindow) {
        Object.defineProperty(globalThis, 'window', previousWindow);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
    }
  });

  test('adds runtime extra headers without overriding bearer authorization', async () => {
    try {
      setRuntimeBearerToken('runtime-token');
      setRuntimeExtraHeaders({
        'CF-Access-Client-Id': 'client-id',
        Authorization: 'Bearer proxy-token',
      });

      const headers = await buildRuntimeAuthHeaders();

      expect(headers.get('CF-Access-Client-Id')).toBe('client-id');
      expect(headers.get('Authorization')).toBe('Bearer runtime-token');
    } finally {
      setRuntimeExtraHeaders(null);
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('sends runtime extra headers when minting URL auth tokens', async () => {
    const previousFetch = globalThis.fetch;
    let seenUrl = '';
    let seenHeaders = new Headers();
    let seenRedirect: RequestRedirect | undefined;
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeBearerToken('runtime-token');
      setRuntimeExtraHeaders({
        'CF-Access-Client-Id': 'client-id',
        Authorization: 'Bearer proxy-token',
      });
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        seenUrl = String(input);
        seenHeaders = new Headers(init?.headers);
        seenRedirect = init?.redirect;
        return new Response(JSON.stringify({ token: 'url-token', expiresAt: Date.now() + 60_000 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const token = await refreshRuntimeUrlAuthToken('https://runtime.example');

      expect(token).toBe('url-token');
      expect(seenUrl).toBe('https://runtime.example/auth/url-token');
      expect(seenHeaders.get('CF-Access-Client-Id')).toBe('client-id');
      expect(seenHeaders.get('Authorization')).toBe('Bearer runtime-token');
      expect(seenRedirect).toBe('error');
    } finally {
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      setRuntimeExtraHeaders(null);
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('does not remint URL auth token when setting equivalent empty runtime headers', async () => {
    const previousFetch = globalThis.fetch;
    let fetchCount = 0;
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeBearerToken('runtime-token');
      setRuntimeExtraHeaders(null);
      globalThis.fetch = (async () => {
        fetchCount += 1;
        return new Response(JSON.stringify({ token: `url-token-${fetchCount}`, expiresAt: Date.now() + 60_000 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const firstToken = await refreshRuntimeUrlAuthToken('https://runtime.example');
      setRuntimeExtraHeaders({});
      const secondToken = await refreshRuntimeUrlAuthToken('https://runtime.example');

      expect(firstToken).toBe('url-token-1');
      expect(secondToken).toBe('url-token-1');
      expect(fetchCount).toBe(1);
    } finally {
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      setRuntimeExtraHeaders(null);
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('keeps a fresh URL token when the server clock is behind this device', async () => {
    const previousFetch = globalThis.fetch;
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeBearerToken('runtime-token');
      // Server clock 90 s behind: its absolute expiry is already past here.
      const mintFromSlowServerClock: typeof fetch = async () => Response.json({
        token: 'fresh-url-token',
        expiresAt: Date.now() - 30_000,
        expiresIn: 60_000,
      });
      globalThis.fetch = mintFromSlowServerClock;

      await refreshRuntimeUrlAuthToken('https://runtime.example');
      const socketUrl = new URL(createRuntimeUrlResolver({ apiBaseUrl: 'https://runtime.example' }).websocket('/api/terminal/ws'));

      expect(socketUrl.searchParams.get('oc_url_token')).toBe('fresh-url-token');
    } finally {
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('never reuses a local URL token for another origin', async () => {
    const previousFetch = globalThis.fetch;
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    let fetchCount = 0;
    try {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
      clearRuntimeUrlAuthToken();
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        fetchCount += 1;
        const origin = new URL(String(input)).origin;
        return Response.json({ token: `${origin}-token`, expiresAt: Date.now() + 60_000 });
      }) as typeof fetch;

      const a = await refreshLocalRuntimeUrlAuthToken('http://127.0.0.1:3001');
      const b = await refreshLocalRuntimeUrlAuthToken('http://127.0.0.1:3002');

      expect(a).toBe('http://127.0.0.1:3001-token');
      expect(b).toBe('http://127.0.0.1:3002-token');
      expect(getLocalRuntimeUrlAuthTokenSync('http://127.0.0.1:3001')).toBe('');
      expect(getLocalRuntimeUrlAuthTokenSync('http://127.0.0.1:3002')).toBe(b);
      expect(fetchCount).toBe(2);
    } finally {
      globalThis.fetch = previousFetch;
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else Reflect.deleteProperty(globalThis, 'window');
      clearRuntimeUrlAuthToken();
    }
  });

  test('rejects a local mint that completes after switching origins', async () => {
    const previousFetch = globalThis.fetch;
    let resolveA!: (response: Response) => void;
    try {
      clearRuntimeUrlAuthToken();
      globalThis.fetch = ((input: RequestInfo | URL) => {
        const origin = new URL(String(input)).origin;
        if (origin.endsWith(':3001')) return new Promise<Response>((resolve) => { resolveA = resolve; });
        return Promise.resolve(Response.json({ token: 'token-b', expiresAt: Date.now() + 60_000 }));
      }) as typeof fetch;

      const requestA = refreshLocalRuntimeUrlAuthToken('http://127.0.0.1:3001');
      const tokenB = await refreshLocalRuntimeUrlAuthToken('http://127.0.0.1:3002');
      resolveA(Response.json({ token: 'token-a', expiresAt: Date.now() + 60_000 }));

      expect(tokenB).toBe('token-b');
      await expect(requestA).rejects.toThrow('stale');
      expect(getLocalRuntimeUrlAuthTokenSync('http://127.0.0.1:3002')).toBe('token-b');
    } finally {
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
    }
  });

  test('times out a stalled URL auth mint with a non-AbortError and allows a fresh retry', async () => {
    const previousFetch = globalThis.fetch;
    let calls = 0;
    let firstAborted = false;
    let markFirstStarted!: () => void;
    const firstStarted = new Promise<void>((resolve) => { markFirstStarted = resolve; });
    jest.useFakeTimers();
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeBearerToken('runtime-token');
      globalThis.fetch = stubFetch((_input, init) => {
        calls += 1;
        if (calls === 1) {
          markFirstStarted();
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              firstAborted = true;
              reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'));
            }, { once: true });
          });
        }
        return Promise.resolve(Response.json({ token: 'recovered-token', expiresAt: Date.now() + 60_000 }));
      });

      const first = refreshRuntimeUrlAuthToken('https://runtime.example');
      const firstErrorPromise = first.then(() => null, (error) => error);
      await firstStarted;
      jest.advanceTimersByTime(8_000);
      const firstError = await firstErrorPromise;

      expect(firstAborted).toBe(true);
      expect(firstError).toBeInstanceOf(Error);
      if (firstError instanceof Error) {
        expect(firstError.name).not.toBe('AbortError');
        expect(firstError.message).toContain('Timed out');
      }

      const second = await refreshRuntimeUrlAuthToken('https://runtime.example');
      expect(second).toBe('recovered-token');
      expect(calls).toBe(2);
    } finally {
      jest.useRealTimers();
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('times out a URL auth mint whose 200 OK JSON body stalls', async () => {
    const previousFetch = globalThis.fetch;
    let signalAborted = false;
    let markJsonStarted!: () => void;
    const jsonStarted = new Promise<void>((resolve) => { markJsonStarted = resolve; });
    jest.useFakeTimers();
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeBearerToken('runtime-token');
      globalThis.fetch = stubFetch(async (_input, init) => {
        init?.signal?.addEventListener('abort', () => { signalAborted = true; }, { once: true });
        return createStalledJsonResponse(markJsonStarted);
      });

      const pending = refreshRuntimeUrlAuthToken('https://runtime.example');
      const errorPromise = pending.then(() => null, (error) => error);
      await jsonStarted;
      jest.advanceTimersByTime(8_000);
      const error = await errorPromise;

      expect(signalAborted).toBe(true);
      expect(error).toBeInstanceOf(Error);
      if (error instanceof Error) {
        expect(error.name).not.toBe('AbortError');
        expect(error.message).toContain('Timed out');
      }
    } finally {
      jest.useRealTimers();
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('bounds a stalled credentialProvider without dispatching fetch after timeout', async () => {
    const previousFetch = globalThis.fetch;
    let fetchCalls = 0;
    let resolveCredential!: (value: { type: 'bearer'; token: string }) => void;
    let markProviderCalled!: () => void;
    const providerCalled = new Promise<void>((resolve) => { markProviderCalled = resolve; });
    jest.useFakeTimers();
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeAuthCredentialProvider(() => {
        markProviderCalled();
        return new Promise((resolve) => { resolveCredential = resolve; });
      });
      globalThis.fetch = stubFetch(async () => {
        fetchCalls += 1;
        return Response.json({ token: 'late-token', expiresAt: Date.now() + 60_000 });
      });

      const pending = refreshRuntimeUrlAuthToken('https://runtime.example');
      const errorPromise = pending.then(() => null, (error) => error);
      await providerCalled;
      jest.advanceTimersByTime(8_000);
      const error = await errorPromise;

      resolveCredential({ type: 'bearer', token: 'too-late' });
      for (let i = 0; i < 6; i += 1) await Promise.resolve();

      expect(error).toBeInstanceOf(Error);
      if (error instanceof Error) {
        expect(error.name).not.toBe('AbortError');
        expect(error.message).toContain('Timed out');
      }
      expect(fetchCalls).toBe(0);
    } finally {
      jest.useRealTimers();
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('passes the deadline signal through relay.fetch and aborts stalled headers and bodies', async () => {
    jest.useFakeTimers();
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeBearerToken('relay-token');
      let mode: 'headers' | 'body' = 'headers';
      let abortedCount = 0;
      const seenSignals: (AbortSignal | undefined)[] = [];
      let markHeadersStarted!: () => void;
      const headersStarted = new Promise<void>((resolve) => { markHeadersStarted = resolve; });
      let markBodyStarted!: () => void;
      const bodyStarted = new Promise<void>((resolve) => { markBodyStarted = resolve; });
      const tunnel: RelayTunnelClient = {
        fetch: (_input, init) => {
          seenSignals.push(init?.signal ?? undefined);
          init?.signal?.addEventListener('abort', () => { abortedCount += 1; }, { once: true });
          if (mode === 'headers') {
            markHeadersStarted();
            return new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
            });
          }
          return Promise.resolve(createStalledJsonResponse(markBodyStarted));
        },
        openWebSocket: () => { throw new Error('unexpected websocket'); },
        getStatus: () => ({ state: 'connected' }),
        subscribeStatus: () => () => undefined,
        retry: () => undefined,
        close: () => undefined,
      };
      adoptRelayTunnel({ relayUrl: 'wss://relay.test', serverId: 'srv-1', hostEncPubJwk: {} }, tunnel);

      const headerAttempt = refreshRuntimeUrlAuthToken().then(() => null, (error) => error);
      await headersStarted;
      jest.advanceTimersByTime(8_000);
      const headerError = await headerAttempt;
      expect(headerError).toBeInstanceOf(Error);
      if (headerError instanceof Error) {
        expect(headerError.name).not.toBe('AbortError');
        expect(headerError.message).toContain('Timed out');
      }

      mode = 'body';
      const bodyAttempt = refreshRuntimeUrlAuthToken().then(() => null, (error) => error);
      await bodyStarted;
      jest.advanceTimersByTime(8_000);
      const bodyError = await bodyAttempt;
      expect(bodyError).toBeInstanceOf(Error);
      if (bodyError instanceof Error) {
        expect(bodyError.name).not.toBe('AbortError');
        expect(bodyError.message).toContain('Timed out');
      }

      expect(seenSignals).toHaveLength(2);
      expect(seenSignals.every((s) => Boolean(s))).toBe(true);
      expect(abortedCount).toBe(2);
    } finally {
      jest.useRealTimers();
      deactivateRelayTunnel();
      clearRuntimeUrlAuthToken();
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('aborts a caller wait independently without disturbing concurrent waiters or clearing cache when pre-aborted', async () => {
    const previousFetch = globalThis.fetch;
    let resolveFetch!: (response: Response) => void;
    let fetchCalls = 0;
    let markFetchStarted!: () => void;
    const fetchStarted = new Promise<void>((resolve) => { markFetchStarted = resolve; });
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeBearerToken('runtime-token');
      setRuntimeUrlAuthToken('still-valid-token', Date.now() + 60_000);

      const preAborted = new AbortController();
      preAborted.abort();
      const preError = await refreshRuntimeUrlAuthToken('https://runtime.example', { signal: preAborted.signal })
        .then(() => null, (error) => error);
      expect(preError).toBeInstanceOf(DOMException);
      if (preError instanceof DOMException) {
        expect(preError.name).toBe('AbortError');
      }
      expect(await refreshRuntimeUrlAuthToken('https://runtime.example')).toBe('still-valid-token');

      clearRuntimeUrlAuthToken();
      globalThis.fetch = stubFetch(() => {
        fetchCalls += 1;
        markFetchStarted();
        return new Promise<Response>((resolve) => { resolveFetch = resolve; });
      });

      const wsController = new AbortController();
      const wsWaiter = refreshRuntimeUrlAuthToken('https://runtime.example', { signal: wsController.signal })
        .then(() => null, (error) => error);
      const otherWaiter = refreshRuntimeUrlAuthToken('https://runtime.example');
      await fetchStarted;

      wsController.abort();
      const wsError = await wsWaiter;
      expect(wsError).toBeInstanceOf(DOMException);
      if (wsError instanceof DOMException) {
        expect(wsError.name).toBe('AbortError');
      }

      resolveFetch(Response.json({ token: 'shared-ok-token', expiresAt: Date.now() + 60_000 }));
      expect(await otherWaiter).toBe('shared-ok-token');
      expect(fetchCalls).toBe(1);
    } finally {
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('aborts the shared flight when its last waiter leaves without clearing local tokens', async () => {
    const previousFetch = globalThis.fetch;
    let calls = 0;
    let firstAborted = false;
    let markFirstStarted!: () => void;
    const firstStarted = new Promise<void>((resolve) => { markFirstStarted = resolve; });
    jest.useFakeTimers();
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeBearerToken('runtime-token');
      globalThis.fetch = stubFetch((_input, init) => {
        calls += 1;
        if (calls === 1) {
          markFirstStarted();
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              firstAborted = true;
              reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'));
            }, { once: true });
          });
        }
        return Promise.resolve(Response.json({ token: 'fresh-after-cancel', expiresAt: Date.now() + 60_000 }));
      });

      const controller = new AbortController();
      const first = refreshRuntimeUrlAuthToken('https://runtime.example', { signal: controller.signal })
        .then(() => null, (error) => error);
      await firstStarted;
      setLocalRuntimeUrlAuthToken('local-keep-token', Date.now() + 60_000, 'http://127.0.0.1:3001');

      controller.abort();
      const firstError = await first;
      expect(firstError).toBeInstanceOf(DOMException);
      if (firstError instanceof DOMException) {
        expect(firstError.name).toBe('AbortError');
      }
      expect(firstAborted).toBe(true);
      expect(getLocalRuntimeUrlAuthTokenSync('http://127.0.0.1:3001')).toBe('local-keep-token');

      // Advancing past 8s must not touch the preserved local token or interfere with a fresh mint.
      jest.advanceTimersByTime(8_000);
      expect(getLocalRuntimeUrlAuthTokenSync('http://127.0.0.1:3001')).toBe('local-keep-token');

      const second = await refreshRuntimeUrlAuthToken('https://runtime.example');
      expect(second).toBe('fresh-after-cancel');
      expect(calls).toBe(2);
    } finally {
      jest.useRealTimers();
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('cancels the deadline timer on parent reset so stale flights reject as stale and preserve replacement tokens', async () => {
    const previousFetch = globalThis.fetch;
    let rejectOldFetch!: (error: Error) => void;
    let markOldStarted!: () => void;
    const oldStarted = new Promise<void>((resolve) => { markOldStarted = resolve; });
    jest.useFakeTimers();
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeBearerToken('old-token');
      globalThis.fetch = stubFetch(() => {
        markOldStarted();
        return new Promise<Response>((_resolve, reject) => {
          rejectOldFetch = reject;
        });
      });

      const oldMint = refreshRuntimeUrlAuthToken('https://runtime.example').then(() => null, (error) => error);
      await oldStarted;

      setRuntimeBearerToken('new-token');
      setRuntimeUrlAuthToken('fresh-runtime-token', Date.now() + 60_000);
      setLocalRuntimeUrlAuthToken('fresh-local-token', Date.now() + 60_000, 'http://127.0.0.1:3001');

      jest.advanceTimersByTime(8_000);
      rejectOldFetch(new Error('late network error'));
      const oldError = await oldMint;

      expect(oldError).toBeInstanceOf(Error);
      if (oldError instanceof Error) {
        expect(oldError.message).toContain('stale');
      }
      expect(await refreshRuntimeUrlAuthToken('https://runtime.example')).toBe('fresh-runtime-token');
      expect(getLocalRuntimeUrlAuthTokenSync('http://127.0.0.1:3001')).toBe('fresh-local-token');
    } finally {
      jest.useRealTimers();
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('aborting the last waiter of an already-detached flight does not invalidate the replacement flight', async () => {
    const previousFetch = globalThis.fetch;
    let calls = 0;
    let resolveNewFetch!: (response: Response) => void;
    let markOldStarted!: () => void;
    const oldStarted = new Promise<void>((resolve) => { markOldStarted = resolve; });
    let markNewStarted!: () => void;
    const newStarted = new Promise<void>((resolve) => { markNewStarted = resolve; });
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeBearerToken('old-token');
      globalThis.fetch = stubFetch((_input, init) => {
        calls += 1;
        if (calls === 1) {
          markOldStarted();
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
          });
        }
        markNewStarted();
        return new Promise<Response>((resolve) => { resolveNewFetch = resolve; });
      });

      const oldController = new AbortController();
      const oldCall = refreshRuntimeUrlAuthToken('https://runtime.example', { signal: oldController.signal })
        .then(() => null, (error) => error);
      await oldStarted;

      // Reset detaches flight 1, starts flight 2, and old caller tears down in the same tick.
      setRuntimeBearerToken('new-token');
      const newCall = refreshRuntimeUrlAuthToken('https://runtime.example');
      oldController.abort();

      await newStarted;
      resolveNewFetch(Response.json({ token: 'replacement-ok-token', expiresAt: Date.now() + 60_000 }));

      expect(await newCall).toBe('replacement-ok-token');
      const oldError = await oldCall;
      expect(oldError).toBeInstanceOf(Error);
    } finally {
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      clearRuntimeAuthCredentialProvider();
    }
  });

  test('shares one total deadline across a guest mint same-runtime credential retry', async () => {
    const previousFetch = globalThis.fetch;
    let resolveCred!: (cred: { type: 'bearer'; token: string }) => void;
    let credCalls = 0;
    let fetchCalls = 0;
    let markFirstCred!: () => void;
    const firstCred = new Promise<void>((resolve) => { markFirstCred = resolve; });
    let markRetriedFetch!: () => void;
    const retriedFetch = new Promise<void>((resolve) => { markRetriedFetch = resolve; });
    jest.useFakeTimers();
    try {
      clearRuntimeUrlAuthToken();
      setRuntimeAuthCredentialProvider(() => {
        credCalls += 1;
        if (credCalls === 1) {
          markFirstCred();
          return new Promise((resolve) => { resolveCred = resolve; });
        }
        return { type: 'bearer', token: 'refreshed-token' };
      });
      globalThis.fetch = stubFetch((_input, init) => {
        fetchCalls += 1;
        if (fetchCalls === 1) markRetriedFetch();
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
        });
      });

      const guestMint = mintGuestFrameUrlAuthToken('panel-1').then(() => null, (error) => error);
      await firstCred;
      jest.advanceTimersByTime(5_000);
      setRuntimeBearerToken('refreshed-token');
      resolveCred({ type: 'bearer', token: 'old-token' });
      await retriedFetch;

      expect(fetchCalls).toBe(1);
      jest.advanceTimersByTime(3_000);
      const guestError = await guestMint;
      expect(guestError).toBeInstanceOf(Error);
      if (guestError instanceof Error) {
        expect(guestError.message).toContain('Timed out');
      }
    } finally {
      jest.useRealTimers();
      globalThis.fetch = previousFetch;
      clearRuntimeUrlAuthToken();
      clearRuntimeAuthCredentialProvider();
    }
  });
});
