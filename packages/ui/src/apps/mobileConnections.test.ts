import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';

import { cancelGuestPageLeave, clearGuestPageDirty, confirmGuestPageLeave, setGuestPageDirty, useGuestPageDirtyStore } from '@/lib/guests/page-dirty';
import { adoptRelayTunnel, getActiveRelayTunnel } from '@/lib/relay/runtime-tunnel';
import type { RelayTunnelClient } from '@/lib/relay/tunnel-client';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeExtraHeadersSync } from '@/lib/runtime-auth';
import { serveTestHttp } from '@/lib/test-http-server';
import { useUIStore } from '@/stores/useUIStore';

import { accountMachineCandidates } from './mobileAccountMachines';
import { resumeAutoConnect } from './mobileAutoConnectGate';
import { autoConnectLastInstance, createMobilePasswordOperationTracker, findSavedConnectionByInstanceId, isActiveRuntimeConnection, loadMobileConnectionHeaders, loadMobileConnections, migrateLegacyInlineTokenRecords, readConnections, reprobeActiveConnection, resumeMobileConnection, secureTokenKeyOf, suppressAutoConnectUntilManualConnect, switchToSavedInstance, upsertMobileConnection, validateMobileConnectionSession, type MobileRelayConfig } from './mobileConnections';
import { forgetPushTokenForConnection, nativePushHasTarget, syncPushTokenToSavedConnections } from './mobilePushTokens';
import { activeServerIsNot, switchToNotifiedInstance } from './notificationInstanceSwitch';
import { buildMobileHeaderValues } from './mobileRequestHeaders';

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;

const createLocalStorageStub = () => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  };
};

const installTestWindow = (native = false) => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    // An event target, so a runtime switch can announce itself.
    value: Object.assign(new EventTarget(), {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      location: { protocol: 'https:' },
      Capacitor: { isNativePlatform: () => native },
      localStorage: createLocalStorageStub(),
    }),
  });
};

const restoreGlobals = () => {
  globalThis.fetch = originalFetch;
  Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
};

const STORAGE_KEY = 'openchamber.mobile.connections.v1';

// Every request these tests spy on carries an absolute URL. Compare its origin,
// not a string prefix: https://protected.example.attacker.test shares the prefix.
const requestOrigin = (raw: string): string | undefined => {
  try {
    return new URL(raw).origin;
  } catch {
    return undefined;
  }
};

const testRelay: MobileRelayConfig = {
  relayUrl: 'wss://relay.example/tunnel',
  serverId: 'srv_test123',
  hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'eHhY', y: 'eVlZ' },
};

describe('mobile HTTP headers', () => {
  const url = 'https://protected.example';
  const config = { url, values: { 'CF-Access-Client-Id': 'client-id', 'CF-Access-Client-Secret': 'client-secret' } };

  test('connection checks refuse redirects before proxy credentials reach another address', async () => {
    installTestWindow();
    let targetRequests = 0;
    const target = await serveTestHttp((_request, response) => {
      targetRequests += 1;
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ authenticated: true }));
    });
    const source = await serveTestHttp((_request, response) => {
      response.writeHead(302, { Location: target.url.toString() });
      response.end();
    });
    const address = source.url.toString().replace(/\/$/, '');
    try {
      expect(await validateMobileConnectionSession({ url: address, requestHeaders: { url: address, values: config.values } })).toBe(false);
      expect(targetRequests).toBe(0);
      expect(await validateMobileConnectionSession({ url: address })).toBe(true);
      expect(targetRequests).toBe(2);
    } finally {
      source.close();
      target.close();
      restoreGlobals();
    }
  });

  test('a machine still reading its key chain after a restart is waited for quietly, not treated as a signed-out session', async () => {
    installTestWindow();
    let sessionAsks = 0;
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      if (requestUrl.endsWith('/health')) return Response.json({ status: 'ok' });
      if (requestUrl.endsWith('/auth/session')) {
        sessionAsks += 1;
        if (sessionAsks === 1) return Response.json({ error: 'not_ready', code: 'account_access_loading', retryable: true }, { status: 503 });
        return Response.json({ authenticated: true, scope: 'client' });
      }
      return Response.json({ ok: true });
    });
    try {
      await upsertMobileConnection({ label: 'Studio', candidates: [{ kind: 'direct', url: 'https://studio.example' }], clientToken: 'client-token', instanceId: 'instance-1' });
      expect(await autoConnectLastInstance({ fast: false })).toEqual({ status: 'connected' });
      expect(sessionAsks).toBe(2);
      expect(getRuntimeApiBaseUrl()).toBe('https://studio.example');
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
      fetchSpy.mockRestore();
      restoreGlobals();
    }
  });

  test('a launch keeps waiting for a loading machine only briefly and never reads it as a sign-out', async () => {
    installTestWindow();
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      if (requestUrl.endsWith('/health')) return Response.json({ status: 'ok' });
      if (requestUrl.endsWith('/auth/session')) return Response.json({ error: 'not_ready', code: 'account_access_loading', retryable: true }, { status: 503 });
      return Response.json({ ok: true });
    });
    try {
      await upsertMobileConnection({ label: 'Studio', candidates: [{ kind: 'direct', url: 'https://studio.example' }], clientToken: 'client-token' });
      const startedAt = Date.now();
      expect(await autoConnectLastInstance({ fast: true })).toEqual({ status: 'unreachable', label: 'Studio' });
      expect(Date.now() - startedAt).toBeLessThan(9_000);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
      fetchSpy.mockRestore();
      restoreGlobals();
    }
  }, 15_000);

  test('leaving for the server list while a reconnect is saving its result keeps the phone off that server', async () => {
    installTestWindow();
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      if (requestUrl.endsWith('/health')) return Response.json({ status: 'ok' });
      return Response.json({ authenticated: true });
    });
    try {
      await upsertMobileConnection({ label: 'Studio', candidates: [{ kind: 'direct', url: 'https://studio.example' }], clientToken: 'client-token' });
      const store = window.localStorage;
      const setItem = store.setItem;
      store.setItem = (key: string, value: string) => {
        setItem(key, value);
        if (key === STORAGE_KEY) suppressAutoConnectUntilManualConnect();
      };
      expect(await autoConnectLastInstance({ fast: false })).toEqual({ status: 'no-candidate' });
      expect(getRuntimeApiBaseUrl()).toBe('');
    } finally {
      resumeAutoConnect();
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
      fetchSpy.mockRestore();
      restoreGlobals();
    }
  });

  test('reload, reconnect and resume send headers; switching instances clears them', async () => {
    installTestWindow();
    const requests: { url: string; headers: Headers }[] = [];
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      const headers = new Headers(init?.headers);
      requests.push({ url: requestUrl, headers });
      if (requestOrigin(requestUrl) === url && headers.get('CF-Access-Client-Secret') !== 'client-secret') return new Response(null, { status: 403 });
      if (requestUrl.endsWith('/health')) return Response.json({ status: 'ok' });
      if (requestUrl.endsWith('/auth/session')) return Response.json({ authenticated: true });
      return Response.json({ ok: true });
    });
    try {
      const saved = await upsertMobileConnection({ label: 'Protected', candidates: [{ kind: 'direct', url }], clientToken: 'client-token', requestHeaders: config });
      expect(await loadMobileConnectionHeaders(saved[0].id)).toEqual(config);
      expect(await autoConnectLastInstance({ fast: false })).toEqual({ status: 'connected' });
      expect(Object.values(JSON.parse(window.localStorage.getItem('openchamber.mobile.lastTransport.v1') ?? '{}'))).toEqual(['direct']);
      expect(await reprobeActiveConnection({ fast: false })).toBe('unchanged');
      expect((await runtimeFetch('/api/config/settings')).ok).toBe(true);
      const session = requests.find((request) => request.url === `${url}/auth/session`);
      expect(session?.headers.get('Authorization')).toBe('Bearer client-token');
      expect(requests.filter((request) => request.url.endsWith('/health')).every(({ headers }) => !headers.has('Authorization'))).toBe(true);
      expect(requests.filter((request) => requestOrigin(request.url) === url && !request.headers.has('CF-Access-Client-Id')).every((request) => request.url === `${url}/health`)).toBe(true);

      await upsertMobileConnection({ label: 'Other', candidates: [{ kind: 'direct', url: 'https://other.example' }] });
      expect(await autoConnectLastInstance({ fast: false })).toEqual({ status: 'connected' });
      expect(getRuntimeExtraHeadersSync()).toEqual({});
      expect(requests.filter((request) => requestOrigin(request.url) === 'https://other.example').every((request) => !request.headers.has('CF-Access-Client-Secret'))).toBe(true);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
      fetchSpy.mockRestore();
      restoreGlobals();
    }
  });

  test('headers never follow a fallback address, and explicit removal survives reload', async () => {
    installTestWindow();
    const fallbackHeaders: Headers[] = [];
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const target = String(input);
      if (requestOrigin(target) === url) return new Response(null, { status: 503 });
      fallbackHeaders.push(new Headers(init?.headers));
      return Response.json(target.endsWith('/health') ? { status: 'ok' } : { authenticated: true });
    });
    try {
      const candidates: Parameters<typeof upsertMobileConnection>[0]['candidates'] = [{ kind: 'direct', url }, { kind: 'direct', url: 'https://fallback.example' }];
      const saved = await upsertMobileConnection({ label: 'Protected', candidates, requestHeaders: config });
      await upsertMobileConnection({ id: saved[0].id, label: 'Renamed', candidates });
      expect(await loadMobileConnectionHeaders(saved[0].id)).toEqual(config);
      expect(await autoConnectLastInstance({ fast: false })).toEqual({ status: 'connected' });
      expect(fallbackHeaders.every((headers) => !headers.has('CF-Access-Client-Secret'))).toBe(true);
      expect(getRuntimeExtraHeadersSync()).toEqual({});
      await upsertMobileConnection({ id: saved[0].id, label: 'Renamed', candidates, requestHeaders: null });
      expect(await loadMobileConnectionHeaders(saved[0].id)).toBeUndefined();
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
      fetchSpy.mockRestore();
      restoreGlobals();
    }
  });

  test('header drafts normalize duplicates and reserve Authorization for the token', () => {
    expect(buildMobileHeaderValues([
      { name: ' X-Proxy ', value: ' first ' },
      { name: 'x-proxy', value: 'second' },
      { name: ' AUTHORIZATION ', value: 'wrong-token' },
      { name: '', value: 'unused' },
    ])).toEqual({ 'x-proxy': 'second' });
    expect(() => buildMobileHeaderValues([{ name: 'X-Proxy', value: 'value\r\nInjected: yes' }])).toThrow();
  });
});

for (const route of ['/health', '/auth/session']) test(`warm direct resume reports HTTP 401 from ${route} on the open route before trying a fallback`, async () => {
  installTestWindow();
  const url = 'https://primary.example';
  const fallback = 'https://fallback.example';
  let rejected = false;
  const requests: string[] = [];
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const address = input instanceof Request ? input.url : input.toString();
    requests.push(address);
    if (rejected && address === `${url}${route}`) return new Response(null, { status: 401 });
    return Response.json({ authenticated: true });
  });
  try {
    await upsertMobileConnection({ label: 'Fixture', candidates: [{ kind: 'direct', url }, { kind: 'direct', url: fallback }], clientToken: 'test-token' });
    expect(await autoConnectLastInstance()).toMatchObject({ status: 'connected' });
    expect(getRuntimeApiBaseUrl()).toBe(url);
    rejected = true;
    requests.length = 0;
    expect(await resumeMobileConnection(true, () => true)).toBe('needs-login');
    expect(requests.some((request) => requestOrigin(request) === fallback)).toBe(false);
  } finally {
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    fetchSpy.mockRestore();
    restoreGlobals();
  }
});

test('HTTP 403 on another saved route leaves a healthy warm connection alone', async () => {
  installTestWindow();
  const saved = 'https://saved-lan.example';
  const active = 'https://open-route.example';
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const address = input instanceof Request ? input.url : input.toString();
    if (requestOrigin(address) === saved) return new Response(null, { status: 403 });
    return Response.json({ authenticated: true });
  });
  try {
    await upsertMobileConnection({ label: 'Fixture', candidates: [{ kind: 'direct', url: saved }, { kind: 'direct', url: active }], clientToken: 'test-token' });
    expect(await autoConnectLastInstance()).toMatchObject({ status: 'connected' });
    expect(getRuntimeApiBaseUrl()).toBe(active);
    expect(await resumeMobileConnection(true, () => true)).toBe('unchanged');
    expect(getRuntimeApiBaseUrl()).toBe(active);
  } finally {
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    fetchSpy.mockRestore();
    restoreGlobals();
  }
});

test('HTTP 401 from a higher-priority saved route leaves a healthy warm direct connection alone', async () => {
  installTestWindow();
  const proxied = 'https://proxied.example';
  const lan = 'https://lan.example';
  let proxyRejects = false;
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const address = input instanceof Request ? input.url : input.toString();
    if (requestOrigin(address) === proxied) return proxyRejects ? new Response(null, { status: 401 }) : new Response(null, { status: 503 });
    return Response.json({ authenticated: true });
  });
  try {
    await upsertMobileConnection({ label: 'Fixture', candidates: [{ kind: 'direct', url: proxied }, { kind: 'direct', url: lan }], clientToken: 'test-token' });
    expect(await autoConnectLastInstance()).toMatchObject({ status: 'connected' });
    expect(getRuntimeApiBaseUrl()).toBe(lan);
    proxyRejects = true;
    expect(await resumeMobileConnection(true, () => true)).toBe('unchanged');
    expect(getRuntimeApiBaseUrl()).toBe(lan);
  } finally {
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    fetchSpy.mockRestore();
    restoreGlobals();
  }
});

for (const deniedRoute of [null, '/health', '/auth/session']) test(`resume exhausts both direct reprobes without abandoning the saved endpoint after ${deniedRoute ? `HTTP 403 from ${deniedRoute}` : 'a fetch error'}`, async () => {
  installTestWindow(true);
  const url = 'https://native.example';
  const delays: number[] = [];
  const timer = window.setTimeout;
  Object.defineProperty(window, 'setTimeout', { value: (handler: () => void, delay?: number, ...args: unknown[]) => {
    if (delay === 4000 || delay === 10000) { delays.push(delay); return timer(handler, 0, ...args); }
    return timer(handler, delay, ...args);
  } });
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    if (!deniedRoute) throw new TypeError('Fixture offline');
    const address = input instanceof Request ? input.url : input.toString();
    return address.endsWith(deniedRoute) ? new Response(null, { status: 403 }) : Response.json({ authenticated: true });
  });
  try {
    await upsertMobileConnection({ label: 'Fixture', candidates: [{ kind: 'direct', url }] });
    switchRuntimeEndpoint({ apiBaseUrl: url, runtimeKey: url, clientToken: null });
    expect(await resumeMobileConnection(true, () => true)).toBe('retained');
    expect(delays).toEqual([4000, 10000]);
    expect(getRuntimeApiBaseUrl()).toBe(url);
  } finally {
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    fetchSpy.mockRestore();
    restoreGlobals();
  }
});

describe('direct address probing', () => {
  afterEach(restoreGlobals);

  test('dead addresses cost one timeout together, and the first live one in order still wins', async () => {
    installTestWindow();
    const asked: string[] = [];
    let live: string | null = null;
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: (input: RequestInfo | URL) => {
      const url = String(input);
      asked.push(url);
      if (live && url.startsWith(live)) {
        return Promise.resolve(Response.json(url.endsWith('/health') ? { ok: true } : { authenticated: true, disabled: true }));
      }
      return new Promise(() => undefined);
    } });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
      { id: 'lan', label: 'LAN', lastUsedAt: 1, candidates: [
        { kind: 'direct', url: 'http://10.0.0.1:1' }, { kind: 'direct', url: 'http://10.0.0.1:1/' },
        { kind: 'direct', url: 'http://10.0.0.2:1' }, { kind: 'direct', url: 'http://10.0.0.3:1' },
      ] },
    ]));

    const started = Date.now();
    expect(await autoConnectLastInstance({ fast: true })).toEqual({ status: 'unreachable', label: 'LAN' });
    // One fast window, not three in a row.
    expect(Date.now() - started).toBeLessThan(4_500);
    // The repeated address is asked once, though a list without a relay keeps its stored copies.
    expect(asked.filter((url) => url.endsWith('/health'))).toEqual([
      'http://10.0.0.1:1/health', 'http://10.0.0.2:1/health', 'http://10.0.0.3:1/health',
    ]);
    expect((await loadMobileConnections())[0]?.candidates).toHaveLength(4);

    live = 'http://10.0.0.2:1';
    asked.length = 0;
    expect(await autoConnectLastInstance({ fast: true })).toEqual({ status: 'connected' });
    // Only the chosen address is asked for the session.
    expect(asked.filter((url) => url.endsWith('/auth/session'))).toEqual(['http://10.0.0.2:1/auth/session']);
  }, 20_000);
});

describe('mobile connection storage', () => {
  test('native LAN metadata keeps both instances and their secure-token flags', async () => {
    try {
      installTestWindow(true);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        {
          id: 'native-a', label: 'Server A', lastUsedAt: 10, hasToken: true,
          candidates: [{ kind: 'direct', url: 'http://192.168.1.10:2606' }],
        },
      ]));
      await upsertMobileConnection({
        label: 'Server B',
        candidates: [{ kind: 'direct', url: 'http://192.168.1.20:2606' }],
      });

      const reloaded = await loadMobileConnections();
      expect(reloaded).toHaveLength(2);
      expect(reloaded.find((connection) => connection.id === 'native-a')).toMatchObject({
        label: 'Server A', hasToken: true,
        candidates: [{ kind: 'direct', url: 'http://192.168.1.10:2606' }],
      });
      expect(reloaded.find((connection) => connection.label === 'Server B')?.id).not.toBe('native-a');
      expect(reloaded.every((connection) => connection.clientToken === undefined)).toBe(true);
    } finally {
      restoreGlobals();
    }
  });

  test('LAN servers keep separate identities and credentials after re-pairing and reload', async () => {
    try {
      installTestWindow();
      const first = await upsertMobileConnection({
        label: 'Server A',
        candidates: [{ kind: 'direct', url: 'http://192.168.1.10:2606' }],
        clientToken: 'token-a',
      });
      const firstId = first[0]?.id;
      const second = await upsertMobileConnection({
        label: 'Server B',
        candidates: [{ kind: 'direct', url: 'http://192.168.1.20:2606' }],
        clientToken: 'token-b',
      });
      expect(second).toHaveLength(2);
      const secondId = second[0]?.id;
      expect(secondId).not.toBe(firstId);

      await upsertMobileConnection({
        label: 'Server A paired again',
        candidates: [{ kind: 'direct', url: 'http://192.168.1.10:2606/' }],
        clientToken: 'token-a-new',
      });

      const reloaded = await loadMobileConnections();
      expect(reloaded).toHaveLength(2);
      expect(reloaded.find((connection) => connection.id === firstId)).toMatchObject({
        label: 'Server A paired again', clientToken: 'token-a-new',
      });
      expect(reloaded.find((connection) => connection.id === secondId)).toMatchObject({
        label: 'Server B', clientToken: 'token-b',
        candidates: [{ kind: 'direct', url: 'http://192.168.1.20:2606' }],
      });
    } finally {
      restoreGlobals();
    }
  });

  test('adding a LAN server preserves a legacy saved LAN server', async () => {
    try {
      installTestWindow();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        { id: 'legacy-a', label: 'Server A', url: 'http://192.168.1.10:2606', lastUsedAt: 10, clientToken: 'token-a' },
      ]));
      await upsertMobileConnection({
        label: 'Server B',
        candidates: [{ kind: 'direct', url: 'http://192.168.1.20:2606' }],
        clientToken: 'token-b',
      });

      const reloaded = await loadMobileConnections();
      expect(reloaded).toHaveLength(2);
      expect(reloaded.find((connection) => connection.id === 'legacy-a')).toMatchObject({
        label: 'Server A', clientToken: 'token-a',
        candidates: [{ kind: 'direct', url: 'http://192.168.1.10:2606' }],
      });
    } finally {
      restoreGlobals();
    }
  });

  test('relay servers stay distinct and re-pair by server identity when the LAN address changes', async () => {
    try {
      installTestWindow();
      const first = await upsertMobileConnection({
        label: 'Server A',
        candidates: [
          { kind: 'direct', url: 'http://192.168.1.10:2606' },
          { kind: 'relay', relay: testRelay },
        ],
        clientToken: 'token-a',
      });
      const firstId = first[0]?.id;
      const secondRelay = { ...testRelay, serverId: 'srv_second' };
      const second = await upsertMobileConnection({
        label: 'Server B',
        candidates: [{ kind: 'relay', relay: secondRelay }],
        clientToken: 'token-b',
      });
      const secondId = second[0]?.id;
      expect(second).toHaveLength(2);
      expect(secondId).not.toBe(firstId);

      await upsertMobileConnection({
        label: 'Server A paired again',
        candidates: [
          { kind: 'direct', url: 'http://192.168.1.30:2606' },
          { kind: 'relay', relay: testRelay },
        ],
        clientToken: 'token-a-new',
      });

      const reloaded = await loadMobileConnections();
      expect(reloaded).toHaveLength(2);
      expect(reloaded.find((connection) => connection.id === firstId)).toMatchObject({
        label: 'Server A paired again', clientToken: 'token-a-new',
        candidates: [
          { kind: 'direct', url: 'http://192.168.1.30:2606' },
          { kind: 'relay', relay: testRelay },
        ],
      });
      expect(reloaded.find((connection) => connection.id === secondId)).toMatchObject({
        label: 'Server B', clientToken: 'token-b',
        candidates: [{ kind: 'relay', relay: secondRelay }],
      });
    } finally {
      restoreGlobals();
    }
  });

  test('LAN servers that advertise the same container address stay separate by server identity', async () => {
    try {
      installTestWindow();
      const serverA: Parameters<typeof upsertMobileConnection>[0]['candidates'] = [{ kind: 'direct', url: 'http://172.17.0.2:3000' }, { kind: 'direct', url: 'http://192.168.1.10:3000' }];
      const first = await upsertMobileConnection({ label: 'Server A', candidates: serverA, serverId: 'srv-a', clientToken: 'token-a' });
      const firstId = first[0]?.id;
      const second = await upsertMobileConnection({
        label: 'Server B',
        candidates: [{ kind: 'direct', url: 'http://172.17.0.2:3000' }, { kind: 'direct', url: 'http://192.168.1.20:3000' }],
        serverId: 'srv-b',
        clientToken: 'token-b',
      });
      expect(second).toHaveLength(2);

      // Tapping A's row reconnects by id, with no serverId: it keeps A's identity
      // and leaves B, which shares the container address, alone.
      await upsertMobileConnection({ id: firstId, label: 'Server A', candidates: serverA });
      await upsertMobileConnection({ label: 'Server A paired again', candidates: serverA, serverId: 'srv-a', clientToken: 'token-a-new' });

      const reloaded = await loadMobileConnections();
      expect(reloaded).toHaveLength(2);
      expect(reloaded.find((connection) => connection.id === firstId)).toMatchObject({
        label: 'Server A paired again', serverId: 'srv-a', clientToken: 'token-a-new',
      });
      expect(reloaded.find((connection) => connection.id !== firstId)).toMatchObject({
        label: 'Server B', serverId: 'srv-b', clientToken: 'token-b',
      });
    } finally {
      restoreGlobals();
    }
  });

  test('only the server auto-connect reached shows as active when two share an address', async () => {
    const fetchMock = mock(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('http://172.17.0.2:3000')) throw new TypeError('unreachable');
      if (url.endsWith('/health')) return Response.json({ status: 'ok', serverId: 'srv-b' });
      if (url.endsWith('/auth/session')) return Response.json({ authenticated: true, scope: 'client' });
      return new Response(null, { status: 404 });
    });
    try {
      installTestWindow();
      globalThis.fetch = fetchMock as typeof fetch;
      await upsertMobileConnection({
        label: 'Server A',
        candidates: [{ kind: 'direct', url: 'http://172.17.0.2:3000' }, { kind: 'direct', url: 'http://192.168.1.10:3000' }],
        serverId: 'srv-a',
        clientToken: 'token-a',
      });
      await upsertMobileConnection({
        label: 'Server B',
        candidates: [{ kind: 'direct', url: 'http://172.17.0.2:3000' }, { kind: 'direct', url: 'http://192.168.1.20:3000' }],
        serverId: 'srv-b',
        clientToken: 'token-b',
      });

      expect(await autoConnectLastInstance({ fast: false })).toEqual({ status: 'connected' });
      const saved = await loadMobileConnections();
      expect(saved).toHaveLength(2);
      expect(saved.filter(isActiveRuntimeConnection).map((connection) => connection.label)).toEqual(['Server B']);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
      restoreGlobals();
    }
  });

  test('cancellation invalidates an in-flight password completion', async () => {
    const tracker = createMobilePasswordOperationTracker();
    const operation = tracker.begin();
    let resolveLogin: () => void = () => {
      throw new Error('Login was not started');
    };
    let switchedRuntime = false;
    const completion = new Promise<void>((resolve) => { resolveLogin = resolve; }).then(() => {
      if (tracker.isCurrent(operation)) switchedRuntime = true;
    });

    tracker.cancel();
    resolveLogin();
    await completion;

    expect(switchedRuntime).toBe(false);
  });

  test('removes inline tokens only after each secure migration succeeds', async () => {
    const result = await migrateLegacyInlineTokenRecords([
      { id: 'ok', url: 'http://ok.example', clientToken: 'token-ok' },
      { id: 'failed', url: 'http://failed.example', clientToken: 'token-failed' },
    ], async (url) => url.includes('ok.example'));

    expect(result.migrated).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.records[0]).toEqual({ id: 'ok', url: 'http://ok.example', hasToken: true });
    expect(result.records[1]).toEqual({ id: 'failed', url: 'http://failed.example', clientToken: 'token-failed' });
  });

  test('entries persisted before candidates migrate to a single direct candidate', async () => {
    try {
      installTestWindow();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        { id: 'a', label: 'Home', url: 'http://192.168.1.10:2606', lastUsedAt: 10, clientToken: 'tok-a' },
        { id: 'b', label: 'Work', url: 'http://work.example', lastUsedAt: 5 },
      ]));

      const connections = await loadMobileConnections();
      expect(connections).toHaveLength(2);
      const home = connections.find((c) => c.id === 'a')!;
      expect(home.candidates).toEqual([{ kind: 'direct', url: 'http://192.168.1.10:2606' }]);
      expect(home.clientToken).toBe('tok-a');
    } finally {
      restoreGlobals();
    }
  });

  test('a relay device round-trips its candidate + token', async () => {
    try {
      installTestWindow();

      await upsertMobileConnection({
        label: 'My Desktop',
        candidates: [{ kind: 'relay', relay: testRelay }],
        clientToken: 'oc_client_secret',
      });

      const connections = await loadMobileConnections();
      expect(connections).toHaveLength(1);
      const saved = connections[0]!;
      expect(saved.candidates).toEqual([{ kind: 'relay', relay: testRelay }]);
      // Web surface: token stays inline like direct connections.
      expect(saved.clientToken).toBe('oc_client_secret');

      // Persisted metadata carries only the three transport fields — no grant/token.
      const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]') as Array<Record<string, unknown>>;
      const rawCandidate = (raw[0].candidates as Array<Record<string, unknown>>)[0];
      expect(rawCandidate.kind).toBe('relay');
      expect(Object.keys(rawCandidate.relay as object).sort()).toEqual(['hostEncPubJwk', 'relayUrl', 'serverId']);
    } finally {
      restoreGlobals();
    }
  });

  test('a multi-transport device persists all candidates in order (LAN then relay)', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Both',
        candidates: [{ kind: 'direct', url: 'http://192.168.1.5:2606' }, { kind: 'relay', relay: testRelay }],
        clientToken: 'tok',
      });

      const connections = await loadMobileConnections();
      expect(connections[0]?.candidates.map((c) => c.kind)).toEqual(['direct', 'relay']);
    } finally {
      restoreGlobals();
    }
  });

  test('a legacy relay entry with malformed transport config is dropped, direct entries survive', async () => {
    try {
      installTestWindow();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        { id: 'bad', label: 'Broken', lastUsedAt: 20, mode: 'relay', relay: { relayUrl: 'wss://relay.example' } },
        { id: 'ok', label: 'Home', url: 'http://192.168.1.10:2606', lastUsedAt: 10 },
      ]));

      const connections = await loadMobileConnections();
      expect(connections).toHaveLength(1);
      expect(connections[0]?.id).toBe('ok');
      expect(connections[0]?.candidates[0]?.kind).toBe('direct');
    } finally {
      restoreGlobals();
    }
  });

  test('a connection made from an account machine is found again by its instance', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({ label: 'Studio Mac', candidates: [{ kind: 'relay', relay: testRelay }], clientToken: 'tok', instanceId: 'instance-1' });
      await upsertMobileConnection({ label: 'Home', candidates: [{ kind: 'direct', url: 'http://192.168.1.10:2606' }] });
      await upsertMobileConnection({ label: 'Studio Mac renamed', candidates: [{ kind: 'relay', relay: testRelay }] });

      const found = findSavedConnectionByInstanceId('instance-1');
      expect(found?.label).toBe('Studio Mac renamed');
      expect(found?.candidates).toEqual([{ kind: 'relay', relay: testRelay }]);
      expect(findSavedConnectionByInstanceId('instance-2')).toBeNull();
    } finally {
      restoreGlobals();
    }
  });

  test('account machine routes become candidates: https first, then plain http, relay last', () => {
    const candidates = accountMachineCandidates({
      source: 'account', id: 'm', instanceId: 'instance-1', serverId: testRelay.serverId, name: 'Studio Mac',
      surface: 'desktop', platform: null, version: null, online: true, lastSeenAt: null, relay: 'connected', current: false,
      routeCheck: 'verified',
      routes: [
        { kind: 'relay', relayUrl: testRelay.relayUrl, serverId: testRelay.serverId, hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'eHhY', y: 'eVlZ' }, sig: null },
        { kind: 'direct', label: 'lan', url: 'http://192.168.1.10:2606/', sig: 'sig' },
        { kind: 'direct', label: 'lan', url: 'ftp://files.example', sig: 'sig' },
        { kind: 'direct', label: 'lan', url: 'https://studio.example/', sig: 'sig' },
      ],
    });
    expect(candidates).toEqual([
      { kind: 'direct', url: 'https://studio.example' },
      { kind: 'direct', url: 'http://192.168.1.10:2606' },
      { kind: 'relay', relay: testRelay },
    ]);
  });

  test('relay and direct devices dedupe independently by candidate identity', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({ label: 'Direct', candidates: [{ kind: 'direct', url: 'http://host.example' }] });
      await upsertMobileConnection({ label: 'Relay', candidates: [{ kind: 'relay', relay: testRelay }] });
      await upsertMobileConnection({ label: 'Relay renamed', candidates: [{ kind: 'relay', relay: testRelay }] });

      const connections = await loadMobileConnections();
      expect(connections).toHaveLength(2);
      const relayEntries = connections.filter((c) => c.candidates.some((x) => x.kind === 'relay'));
      expect(relayEntries).toHaveLength(1);
      expect(relayEntries[0]?.label).toBe('Relay renamed');
    } finally {
      restoreGlobals();
    }
  });
});

for (const identity of [{ serverId: 'saved' }, { pushServerId: 'saved' }]) {
  test(`auto-connect and warm resume require the saved ${Object.keys(identity)[0]} before sending a bearer`, async () => {
    installTestWindow();
    const url = 'https://runtime.example';
    let serverId: string | undefined = 'other';
    const requests: [string, string | null][] = [];
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (path === '/health' || path === '/auth/session') requests.push([path, new Headers(init?.headers).get('Authorization')]);
      return Response.json(path === '/health' ? { serverId } : { authenticated: true });
    });
    try {
      await upsertMobileConnection({ ...identity, label: 'Saved', candidates: [{ kind: 'direct', url }], clientToken: 'fixture' });
      expect((await autoConnectLastInstance()).status).toBe('unreachable');
      expect(requests.splice(0)).toEqual([['/health', null]]);
      serverId = 'saved';
      expect((await autoConnectLastInstance()).status).toBe('connected');
      expect(requests.splice(0)).toEqual([['/health', null], ['/auth/session', 'Bearer fixture']]);
      serverId = undefined;
      expect(await resumeMobileConnection(true, () => true)).toBe('identity-mismatch');
      expect(new Set(requests.map(String))).toEqual(new Set(['/health,']));
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
      fetchSpy.mockRestore();
      restoreGlobals();
    }
  });
}

describe('validateMobileConnectionSession', () => {
  test('accepts a reachable authenticated runtime', async () => {
    const fetchMock = mock(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/health')) return Response.json({ ok: true });
      if (url.endsWith('/auth/session')) return Response.json({ authenticated: true, scope: 'client' });
      return new Response(null, { status: 404 });
    });
    try {
      installTestWindow();
      globalThis.fetch = fetchMock as typeof fetch;

      const result = await validateMobileConnectionSession({ url: 'https://runtime.example', clientToken: 'token' });
      expect(result).toBe(true);
    } finally {
      restoreGlobals();
    }
  });

  test('rejects unreachable runtimes', async () => {
    try {
      installTestWindow();
      globalThis.fetch = mock(async () => new Response(null, { status: 503 })) as typeof fetch;

      const result = await validateMobileConnectionSession({ url: 'https://runtime.example', clientToken: 'token' });
      expect(result).toBe(false);
    } finally {
      restoreGlobals();
    }
  });

  test('rejects invalid or unauthenticated sessions', async () => {
    const fetchMock = mock(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/health')) return Response.json({ ok: true });
      return Response.json({ authenticated: false }, { status: 401 });
    });
    try {
      installTestWindow();
      globalThis.fetch = fetchMock as typeof fetch;

      const result = await validateMobileConnectionSession({ url: 'https://runtime.example', clientToken: 'expired' });
      expect(result).toBe(false);
    } finally {
      restoreGlobals();
    }
  });
});

// The tunnel client imports the host key before it dials, so it must be real.
const relayHostKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const liveRelay: MobileRelayConfig = { ...testRelay, hostEncPubJwk: await crypto.subtle.exportKey('jwk', relayHostKeys.publicKey) };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('relay probe while the runtime is on the relay', () => {
  const originalWebSocket = globalThis.WebSocket;

  // Every relay dial from this device. The hosted relay keeps one client leg per
  // server, so a dial here would replace the runtime's live leg.
  const dials: string[] = [];
  // How the relay answers each dial.
  let relayCloseCode = 4002;
  class RecordingRelaySocket {
    binaryType = 'blob';
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    constructor(url: string) {
      dials.push(url);
      const code = relayCloseCode;
      setTimeout(() => this.onclose?.({ code, reason: '' }), 0);
    }
    send() {}
    close() {}
  }

  const connectThroughRuntimeTunnel = (answer: (path: string) => Promise<Response>, runtimeKey = 'relay-device') => {
    const requests: string[] = [];
    let closed = 0;
    const tunnel: RelayTunnelClient = {
      fetch: (input) => {
        requests.push(String(input));
        return answer(String(input));
      },
      openWebSocket() { throw new Error('the probe opens no socket'); },
      getStatus: () => ({ state: 'connected' }),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      close: () => { closed += 1; },
    };
    adoptRelayTunnel(liveRelay, tunnel);
    switchRuntimeEndpoint({ apiBaseUrl: 'https://localhost', clientToken: null, runtimeKey, relay: liveRelay });
    return { requests, closedCount: () => closed };
  };

  const installRelayWindow = () => {
    dials.length = 0;
    Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: RecordingRelaySocket });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: Object.assign(new EventTarget(), {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        location: { protocol: 'https:', origin: 'https://localhost' },
        Capacitor: { isNativePlatform: () => false },
        localStorage: createLocalStorageStub(),
      }),
    });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
      { id: 'relay-device', label: 'Relay', lastUsedAt: 1, candidates: [{ kind: 'relay', relay: liveRelay }] },
    ]));
  };

  const restoreRelayGlobals = () => {
    relayCloseCode = 4002;
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: originalWebSocket });
    restoreGlobals();
  };

  test('a background auto-connect asks through the live tunnel and leaves it open', async () => {
    try {
      installRelayWindow();
      const runtime = connectThroughRuntimeTunnel(async () => Response.json({ authenticated: true, scope: 'client' }));

      const outcome = await autoConnectLastInstance({ fast: false, skipIfConnected: true });

      expect(outcome).toEqual({ status: 'no-candidate' });
      expect(runtime.requests).toContain('/auth/session');
      expect(dials).toEqual([]);
      expect(runtime.closedCount()).toBe(0);
      expect(getActiveRelayTunnel()?.getStatus().state).toBe('connected');
    } finally {
      restoreRelayGlobals();
    }
  });

  test('a warm relay survives a fetch error and HTTP 403, but HTTP 401 requires login', async () => {
    try {
      installRelayWindow();
      Object.assign(window, { Capacitor: { isNativePlatform: () => true } });
      const timer = window.setTimeout;
      Object.defineProperty(window, 'setTimeout', { value: (handler: () => void, delay?: number, ...args: unknown[]) => timer(handler, delay === 4000 || delay === 10000 ? 0 : delay, ...args) });
      const key = `relay:${liveRelay.serverId}@${liveRelay.relayUrl}`;
      let status: number | null = null;
      const relay = connectThroughRuntimeTunnel(async () => {
        if (status !== null) return new Response(null, { status });
        throw new TypeError('Fixture offline');
      }, key);

      expect(await resumeMobileConnection(true, () => true)).toBe('retained');
      expect(relay.requests.filter((path) => path === '/auth/session')).toHaveLength(3);
      expect(relay.closedCount()).toBe(0);
      expect(getRuntimeKey()).toBe(key);
      status = 403;
      expect(await resumeMobileConnection(true, () => true)).toBe('retained');
      expect(relay.requests.filter((path) => path === '/auth/session')).toHaveLength(6);
      expect(getRuntimeKey()).toBe(key);
      status = 401;
      expect(await resumeMobileConnection(true, () => true)).toBe('needs-login');
      expect(relay.requests.filter((path) => path === '/auth/session')).toHaveLength(7);
    } finally {
      restoreRelayGlobals();
    }
  });

  test('a late relay answer after a direct win leaves the borrowed tunnel open', async () => {
    let relayAnswered = false;
    try {
      installRelayWindow();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        { id: 'relay-device', label: 'Relay', lastUsedAt: 1, candidates: [{ kind: 'direct', url: 'https://lan.example' }, { kind: 'relay', relay: liveRelay }] },
      ]));
      // Direct answers after the relay head start, the relay a moment later:
      // the relay result arrives once the race has settled on direct.
      Object.defineProperty(globalThis, 'fetch', { configurable: true, value: async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/health')) {
          await sleep(1_700);
          return Response.json({ ok: true, serverId: liveRelay.serverId });
        }
        return Response.json({ authenticated: true, scope: 'client' });
      } });
      const runtime = connectThroughRuntimeTunnel(async (path) => {
        if (path !== '/auth/session') return Response.json({});
        await sleep(600);
        relayAnswered = true;
        return Response.json({ authenticated: true, scope: 'client' });
      });

      const outcome = await autoConnectLastInstance({ fast: false, skipIfConnected: true });
      while (!relayAnswered) await sleep(20);
      await sleep(0);

      expect(outcome).toEqual({ status: 'no-candidate' });
      expect(runtime.requests).toContain('/auth/session');
      expect(dials).toEqual([]);
      expect(runtime.closedCount()).toBe(0);
    } finally {
      restoreRelayGlobals();
    }
  });

  test('a probe dials its own tunnel only when the live one gives no answer', async () => {
    try {
      installRelayWindow();
      const runtime = connectThroughRuntimeTunnel(async () => { throw new Error('relay tunnel reset'); });

      const outcome = await autoConnectLastInstance({ fast: true, skipIfConnected: true });

      expect(outcome.status).toBe('unreachable');
      expect(runtime.requests).toContain('/auth/session');
      expect(dials).toHaveLength(1);
      expect(runtime.closedCount()).toBe(0);
    } finally {
      restoreRelayGlobals();
    }
  });

  test('a relay refusal over its limits is reported as such, after a single dial', async () => {
    try {
      installRelayWindow();
      relayCloseCode = 4029;

      const outcome = await autoConnectLastInstance({ fast: false });

      expect(outcome).toEqual({ status: 'relay-limit', label: 'Relay' });
      expect(dials).toHaveLength(1);
    } finally {
      restoreRelayGlobals();
    }
  });

  test('a device that last connected over the relay dials it without waiting for dead direct addresses', async () => {
    const dialedWithin = async (lastTransport: string | null, waitMs: number) => {
      installRelayWindow();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        { id: 'relay-device', label: 'Relay', lastUsedAt: 1, candidates: [{ kind: 'direct', url: 'https://lan.example' }, { kind: 'relay', relay: liveRelay }] },
      ]));
      if (lastTransport) {
        window.localStorage.setItem('openchamber.mobile.lastTransport.v1', JSON.stringify({ [`relay:${liveRelay.serverId}@${liveRelay.relayUrl}`]: lastTransport }));
      }
      // A LAN address away from home: the request hangs until its timeout.
      Object.defineProperty(globalThis, 'fetch', { configurable: true, value: () => new Promise(() => undefined) });
      try {
        const outcome = autoConnectLastInstance({ fast: true });
        await sleep(waitMs);
        const dialed = dials.length;
        await outcome;
        return dialed;
      } finally {
        restoreRelayGlobals();
      }
    };

    expect(await dialedWithin('relay', 300)).toBe(1);
    // Without the record, and after a direct connection, direct keeps its head start.
    expect(await dialedWithin(null, 300)).toBe(0);
    expect(await dialedWithin('direct', 300)).toBe(0);
  }, 20_000);

  describe('a machine saved from an account', () => {
    const answerWakes = (status: number, live: string | null = null) => {
      const dialsAtWake: number[] = [];
      Object.defineProperty(globalThis, 'fetch', { configurable: true, value: async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/openchamber-account/wake')) {
          dialsAtWake.push(dials.length);
          return Response.json({}, { status });
        }
        if (live && url.startsWith(live)) return Response.json(url.endsWith('/health') ? { ok: true, serverId: liveRelay.serverId } : { authenticated: true, scope: 'client' });
        return new Response(null, { status: 503 });
      } });
      return dialsAtWake;
    };
    const saveMachine = (candidates: object[], instanceId?: string) => {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: 'relay-device', label: 'Relay', lastUsedAt: 1, candidates, instanceId }]));
    };

    test('is woken before the relay dial, and dialed even when the wake fails', async () => {
      for (const wakeStatus of [202, 500]) {
        try {
          installRelayWindow();
          saveMachine([{ kind: 'relay', relay: liveRelay }], 'inst_1');
          const dialsAtWake = answerWakes(wakeStatus);

          expect(await autoConnectLastInstance({ fast: true })).toEqual({ status: 'unreachable', label: 'Relay' });
          expect(dialsAtWake).toEqual([0]);
          expect(dials).toHaveLength(1);
        } finally {
          restoreRelayGlobals();
        }
      }
    });

    test('is not woken when a direct address answers', async () => {
      try {
        installRelayWindow();
        saveMachine([{ kind: 'direct', url: 'https://lan.example' }, { kind: 'relay', relay: liveRelay }], 'inst_1');
        const dialsAtWake = answerWakes(202, 'https://lan.example');

        expect(await autoConnectLastInstance({ fast: true })).toEqual({ status: 'connected' });
        expect(dialsAtWake).toEqual([]);
        expect(dials).toEqual([]);
      } finally {
        restoreRelayGlobals();
      }
    });

    test('a connection without an account instance is never woken', async () => {
      try {
        installRelayWindow();
        saveMachine([{ kind: 'relay', relay: liveRelay }]);
        const dialsAtWake = answerWakes(202);

        await autoConnectLastInstance({ fast: true });
        expect(dialsAtWake).toEqual([]);
        expect(dials).toHaveLength(1);
      } finally {
        restoreRelayGlobals();
      }
    });
  });

  test('a LAN address that answers with a proxy sign-in page keeps the device on the relay', async () => {
    // An authenticating reverse proxy in front of the server: without its own
    // cookie it redirects every request to a sign-in page that answers 200.
    const proxy = await serveTestHttp((request, response) => {
      if (request.url?.startsWith('/login')) {
        response.setHeader('Content-Type', 'text/html');
        response.end('<!doctype html><title>Sign in</title>');
        return;
      }
      response.writeHead(307, { Location: '/login' });
      response.end();
    });
    try {
      installRelayWindow();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        {
          id: 'relay-device', label: 'Relay', lastUsedAt: 1, clientToken: 'relay-token',
          candidates: [{ kind: 'direct', url: proxy.url.toString().replace(/\/$/, '') }, { kind: 'relay', relay: liveRelay }],
        },
      ]));
      connectThroughRuntimeTunnel(async () => Response.json({ authenticated: true, scope: 'client' }));
      switchRuntimeEndpoint({ apiBaseUrl: 'https://localhost', clientToken: 'relay-token', runtimeKey: `relay:${liveRelay.serverId}@${liveRelay.relayUrl}`, relay: liveRelay });

      expect(await reprobeActiveConnection({ fast: false })).toBe('unchanged');
      expect(getActiveRelayTunnel()?.getStatus().state).toBe('connected');
    } finally {
      proxy.close();
      restoreRelayGlobals();
    }
  });

  test('refreshing the advertised addresses collapses saved copies of an HTTPS LAN address and then leaves the list alone', async () => {
    const results: string[] = [];
    const logSpy = spyOn(console, 'info').mockImplementation((_tag, step, detail) => {
      if (step === 'candidates:refresh-result') results.push(String(detail));
    });
    try {
      installRelayWindow();
      // Run the delayed candidate refresh at once.
      const timer = window.setTimeout;
      Object.defineProperty(window, 'setTimeout', { value: (handler: () => void, delay?: number) => timer(handler, delay === 5_000 ? 0 : delay) });
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        {
          id: 'relay-device', label: 'Relay', lastUsedAt: 1,
          candidates: [
            { kind: 'direct', url: 'https://lan.example' }, { kind: 'direct', url: 'https://lan.example/' },
            { kind: 'direct', url: 'https://public.example' }, { kind: 'direct', url: 'https://lan.example' },
            { kind: 'relay', relay: liveRelay },
          ],
        },
      ]));
      const asked: string[] = [];
      Object.defineProperty(globalThis, 'fetch', { configurable: true, value: async (input: RequestInfo | URL) => {
        asked.push(String(input));
        throw new TypeError('Fixture offline');
      } });
      connectThroughRuntimeTunnel(async (path) => Response.json(path.endsWith('/connection/candidates')
        ? { serverId: liveRelay.serverId, candidates: [{ type: 'lan', url: 'https://lan.example/' }] }
        : { authenticated: true, scope: 'client' }), `relay:${liveRelay.serverId}@${liveRelay.relayUrl}`);

      expect(await reprobeActiveConnection()).toBe('unchanged');
      expect(asked).toEqual(['https://lan.example/health', 'https://public.example/health']);

      // A refresh that changed the list probes again, which schedules the second refresh.
      const deadline = Date.now() + 3_000;
      while (!results.includes(JSON.stringify({ result: 'unchanged' })) && Date.now() < deadline) await sleep(10);
      expect(results).toContain(JSON.stringify({ result: 'updated' }));
      expect(results).toContain(JSON.stringify({ result: 'unchanged' }));
      const saved = (await loadMobileConnections())[0]?.candidates;
      expect(saved?.map((candidate) => candidate.kind === 'relay' ? candidate.relay.serverId : candidate.url))
        .toEqual(['https://lan.example', 'https://public.example', liveRelay.serverId]);
    } finally {
      logSpy.mockRestore();
      restoreRelayGlobals();
    }
  });

  test('a LAN proxy that returns HTTP 401 does not force login on a healthy warm relay', async () => {
    const proxy = await serveTestHttp((_request, response) => {
      response.writeHead(401);
      response.end();
    });
    try {
      installRelayWindow();
      const key = `relay:${liveRelay.serverId}@${liveRelay.relayUrl}`;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        {
          id: 'relay-device', label: 'Relay', lastUsedAt: 1, clientToken: 'relay-token',
          candidates: [{ kind: 'direct', url: proxy.url.toString().replace(/\/$/, '') }, { kind: 'relay', relay: liveRelay }],
        },
      ]));
      const runtime = connectThroughRuntimeTunnel(async () => Response.json({ authenticated: true, scope: 'client' }), key);

      expect(await resumeMobileConnection(true, () => true)).toBe('unchanged');
      expect(getRuntimeKey()).toBe(key);
      expect(getActiveRelayTunnel()?.getStatus().state).toBe('connected');
      expect(runtime.closedCount()).toBe(0);
    } finally {
      proxy.close();
      restoreRelayGlobals();
    }
  });

  test('a fallback LAN proxy without the server identity receives no session request', async () => {
    const requests: string[] = [];
    const proxy = await serveTestHttp((request, response) => {
      requests.push(request.url ?? '');
      if (request.url === '/login') {
        response.setHeader('Content-Type', 'text/html');
        response.end('<!doctype html><title>Sign in</title>');
        return;
      }
      response.writeHead(307, { Location: '/login' });
      response.end();
    });
    try {
      installRelayWindow();
      const key = `relay:${liveRelay.serverId}@${liveRelay.relayUrl}`;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        {
          id: 'relay-device', label: 'Relay', lastUsedAt: 1, clientToken: 'relay-token',
          candidates: [{ kind: 'relay', relay: liveRelay }, { kind: 'direct', url: proxy.url.toString().replace(/\/$/, '') }],
        },
      ]));
      connectThroughRuntimeTunnel(async () => new Response(null, { status: 503 }), key);

      expect(await reprobeActiveConnection({ fast: false, warm: true })).toBe('unreachable');
      expect(requests).toContain('/health');
      expect(requests).not.toContain('/auth/session');
    } finally {
      proxy.close();
      restoreRelayGlobals();
    }
  });

  test('a push token skips a proxy sign-in page and reaches the server over the relay', async () => {
    try {
      installRelayWindow();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
        {
          id: 'relay-device', label: 'Relay', lastUsedAt: 1, clientToken: 'relay-token',
          candidates: [{ kind: 'direct', url: 'https://proxy.example' }, { kind: 'relay', relay: liveRelay }],
        },
      ]));
      const directCalls: string[] = [];
      Object.defineProperty(globalThis, 'fetch', { configurable: true, value: async (input: RequestInfo | URL) => {
        directCalls.push(String(input));
        return new Response('<!doctype html><title>Sign in</title>', { headers: { 'Content-Type': 'text/html' } });
      } });
      const runtime = connectThroughRuntimeTunnel(async () => Response.json({ ok: true }));

      await syncPushTokenToSavedConnections({ token: 'device-token' }, 'register');

      expect(directCalls).not.toContain('https://proxy.example/api/push/apns-token');
      expect(runtime.requests).toContain('/api/push/apns-token');
    } finally {
      restoreRelayGlobals();
    }
  });

  test('a relay refusal for another reason stays unreachable', async () => {
    try {
      installRelayWindow();
      relayCloseCode = 4002;

      const outcome = await autoConnectLastInstance({ fast: true });

      expect(outcome).toEqual({ status: 'unreachable', label: 'Relay' });
    } finally {
      restoreRelayGlobals();
    }
  });
});

describe('push notifications across saved instances', () => {
  test('registers and unregisters on every saved server once', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      await upsertMobileConnection({
        label: 'Server B', serverId: 'srv-b',
        candidates: [{ kind: 'direct', url: 'https://b.example' }], clientToken: 'token-b',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://b.example', runtimeKey: 'server:srv-b', clientToken: 'token-b' });
      const calls: { url: string; method: string; token: string }[] = [];
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        calls.push({ url, method: init?.method || 'GET', token: new Headers(init?.headers).get('Authorization') ?? '' });
        if (url.endsWith('/health')) return Response.json({ status: 'ok', serverId: url.startsWith('https://a.example') ? 'srv-a' : 'srv-b' });
        return Response.json({ ok: true });
      });
      const pushCalls = () => calls
        .filter((call) => call.url.endsWith('/api/push/apns-token'))
        .map((call) => `${call.method} ${call.url} ${call.token}`)
        .sort();
      try {
        expect(await syncPushTokenToSavedConnections({ token: 'device-token', platform: 'ios', environment: 'production' }, 'register')).toBe(true);
        expect(pushCalls()).toEqual([
          'POST https://a.example/api/push/apns-token Bearer token-a',
          'POST https://b.example/api/push/apns-token Bearer token-b',
        ]);

        calls.length = 0;
        await syncPushTokenToSavedConnections({ token: 'device-token' }, 'unregister');
        expect(pushCalls()).toEqual([
          'DELETE https://a.example/api/push/apns-token Bearer token-a',
          'DELETE https://b.example/api/push/apns-token Bearer token-b',
        ]);
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a home-network-only active server stops push only when no other saved server can deliver', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Home', serverId: 'srv-home',
        candidates: [{ kind: 'direct', url: 'https://home.example' }], clientToken: 'token-home',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://home.example', runtimeKey: 'server:srv-home', clientToken: 'token-home' });
      expect(nativePushHasTarget({ localOnly: true })).toBe(false);
      expect(nativePushHasTarget({ localOnly: false })).toBe(true);

      await upsertMobileConnection({
        label: 'Office', serverId: 'srv-office',
        candidates: [{ kind: 'direct', url: 'https://office.example' }], clientToken: 'token-office',
      });
      expect(nativePushHasTarget({ localOnly: true })).toBe(true);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      restoreGlobals();
    }
  });

  test('removing an instance unregisters it after a registration already on its way there', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      await upsertMobileConnection({
        label: 'Server B', serverId: 'srv-b',
        candidates: [{ kind: 'direct', url: 'https://b.example' }], clientToken: 'token-b',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://a.example', runtimeKey: 'server:srv-a', clientToken: 'token-a' });
      const seen: string[] = [];
      let releaseRegistration: () => void = () => undefined;
      const registrationHeld = new Promise<void>((resolve) => { releaseRegistration = resolve; });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        if (!url.startsWith('https://b.example/api/push/apns-token')) return Response.json({ ok: true, status: 'ok', serverId: url.startsWith('https://b.') ? 'srv-b' : 'srv-a' });
        seen.push(init?.method ?? 'GET');
        if (init?.method === 'POST') await registrationHeld;
        return Response.json({ ok: true });
      });
      const settle = async (done: () => boolean) => {
        for (let turn = 0; turn < 1000 && !done(); turn += 1) await Promise.resolve();
      };
      try {
        const registering = syncPushTokenToSavedConnections({ token: 'device-token' }, 'register');
        await settle(() => seen.includes('POST'));
        const serverB = (await loadMobileConnections()).find((connection) => connection.label === 'Server B');
        if (!serverB) throw new Error('missing server B');
        await forgetPushTokenForConnection(serverB);
        await settle(() => seen.includes('DELETE'));
        expect(seen).toEqual(['POST']);

        releaseRegistration();
        await registering;
        await settle(() => seen.includes('DELETE'));
        expect(seen).toEqual(['POST', 'DELETE']);
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a notification from a saved server that never told its identity still finds it', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      await upsertMobileConnection({
        label: 'Old manual', candidates: [{ kind: 'direct', url: 'https://old.example' }], clientToken: 'token-old',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://a.example', runtimeKey: 'server:srv-a', clientToken: 'token-a' });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.startsWith('https://old.example/health')) return Response.json({ status: 'ok', serverId: 'srv-old' });
        if (url.startsWith('https://old.example/auth/session')) return Response.json({ authenticated: true, scope: 'client' });
        return Response.json({ status: 'ok', serverId: 'srv-a' });
      });
      try {
        expect(await switchToSavedInstance('srv-old')).toBe('switched');
        expect(getRuntimeApiBaseUrl()).toBe('https://old.example');
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a notification never switches to an address that now answers as another server', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      await upsertMobileConnection({
        label: 'Server B', candidates: [{ kind: 'direct', url: 'https://b.example' }], clientToken: 'token-b',
      });
      const saved = await loadMobileConnections();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]')
        .map((entry: { label: string }) => (entry.label === 'Server B' ? { ...entry, pushServerId: 'srv-b' } : entry))));
      expect(saved).toHaveLength(2);
      switchRuntimeEndpoint({ apiBaseUrl: 'https://a.example', runtimeKey: 'server:srv-a', clientToken: 'token-a' });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.startsWith('https://b.example/health')) return Response.json({ status: 'ok', serverId: 'srv-stranger' });
        if (url.startsWith('https://b.example/auth/session')) return Response.json({ authenticated: true, disabled: true });
        return Response.json({ status: 'ok', serverId: 'srv-a' });
      });
      try {
        expect(await switchToSavedInstance('srv-b')).toBe('unavailable');
        expect(getRuntimeApiBaseUrl()).toBe('https://a.example');
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('does not hand the token to a direct address that reports another server or none', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      await upsertMobileConnection({
        label: 'Server B', serverId: 'srv-b',
        candidates: [{ kind: 'direct', url: 'https://b.example' }], clientToken: 'token-b',
      });
      await upsertMobileConnection({
        label: 'Server C', serverId: 'srv-c',
        candidates: [{ kind: 'direct', url: 'https://proxy.example' }], clientToken: 'token-c',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://b.example', runtimeKey: 'server:srv-b', clientToken: 'token-b' });
      const calls: string[] = [];
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        calls.push(url);
        if (url.startsWith('https://a.example/health')) return Response.json({ status: 'ok', serverId: 'srv-other' });
        if (url.startsWith('https://b.example/health')) return Response.json({ status: 'ok', serverId: 'srv-b' });
        // An authenticating proxy answers every path with its sign-in page.
        if (url.startsWith('https://proxy.example/')) return new Response('<!doctype html><title>Sign in</title>', { headers: { 'Content-Type': 'text/html' } });
        return Response.json({ ok: true });
      });
      try {
        await syncPushTokenToSavedConnections({ token: 'device-token' }, 'register');
        expect(calls).not.toContain('https://a.example/api/push/apns-token');
        expect(calls).not.toContain('https://proxy.example/api/push/apns-token');
        expect(calls).toContain('https://b.example/api/push/apns-token');
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('an unreachable or home-network-only active server leaves the other servers registered', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      await upsertMobileConnection({
        label: 'Server B', serverId: 'srv-b',
        candidates: [{ kind: 'direct', url: 'https://b.example' }], clientToken: 'token-b',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://b.example', runtimeKey: 'server:srv-b', clientToken: 'token-b' });
      let activeAnswer: 'down' | 'local-only' = 'down';
      const pushes: string[] = [];
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/api/push/apns-token')) pushes.push(url);
        if (url.startsWith('https://b.example/health') && activeAnswer === 'down') return new Response(null, { status: 503 });
        if (url === 'https://b.example/api/push/apns-token') return Response.json({ ok: true, localOnly: true });
        if (url.endsWith('/health')) return Response.json({ status: 'ok', serverId: url.startsWith('https://a.example') ? 'srv-a' : 'srv-b' });
        return Response.json({ ok: true });
      });
      try {
        expect(await syncPushTokenToSavedConnections({ token: 'device-token' }, 'register')).toBe(false);
        expect(pushes).toEqual(['https://a.example/api/push/apns-token']);

        pushes.length = 0;
        activeAnswer = 'local-only';
        expect(await syncPushTokenToSavedConnections({ token: 'device-token' }, 'register')).toBe(true);
        expect(pushes.sort()).toEqual(['https://a.example/api/push/apns-token', 'https://b.example/api/push/apns-token']);
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('learning a manual server identity keeps a paired entry and its relay', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Paired', serverId: 'srv-pair',
        candidates: [
          { kind: 'direct', url: 'https://lan.example' },
          { kind: 'relay', relay: { ...testRelay, serverId: 'srv-pair' } },
        ],
        clientToken: 'token-pair',
      });
      await upsertMobileConnection({
        label: 'Manual', candidates: [{ kind: 'direct', url: 'https://manual.example' }], clientToken: 'token-manual',
      });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/health')) return Response.json({ status: 'ok', serverId: 'srv-pair' });
        if (url.endsWith('/auth/session')) return Response.json({ authenticated: true, scope: 'client' });
        return Response.json({ ok: true });
      });
      try {
        expect(await autoConnectLastInstance({ fast: false })).toEqual({ status: 'connected' });
        const connections = await loadMobileConnections();
        expect(connections).toHaveLength(2);
        expect(connections.find((connection) => connection.label === 'Manual')?.pushServerId).toBe('srv-pair');
        expect(connections.find((connection) => connection.label === 'Paired')?.candidates).toEqual([
          { kind: 'direct', url: 'https://lan.example' },
          { kind: 'relay', relay: { ...testRelay, serverId: 'srv-pair' } },
        ]);
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('moves to the next direct address when one answers with an error', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Multi', serverId: 'srv-multi',
        candidates: [
          { kind: 'direct', url: 'https://bad.example' },
          { kind: 'direct', url: 'https://good.example' },
        ],
        clientToken: 'token-multi',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://bad.example', runtimeKey: 'server:srv-multi', clientToken: 'token-multi' });
      const pushes: string[] = [];
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/health')) return Response.json({ status: 'ok', serverId: 'srv-multi' });
        if (url.endsWith('/api/push/apns-token')) {
          pushes.push(url);
          if (url.startsWith('https://bad.example')) return new Response(null, { status: 503 });
        }
        return Response.json({ ok: true });
      });
      try {
        await syncPushTokenToSavedConnections({ token: 'device-token' }, 'register');
        expect(pushes).toEqual([
          'https://bad.example/api/push/apns-token',
          'https://good.example/api/push/apns-token',
        ]);
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a direct connect learns the server identity for a later notification', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Manual', candidates: [{ kind: 'direct', url: 'https://manual.example' }], clientToken: 'token-manual',
      });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/health')) return Response.json({ status: 'ok', serverId: 'srv-manual' });
        if (url.endsWith('/auth/session')) return Response.json({ authenticated: true, scope: 'client' });
        return Response.json({ ok: true });
      });
      try {
        expect(await autoConnectLastInstance({ fast: false })).toEqual({ status: 'connected' });
        expect((await loadMobileConnections())[0]).toMatchObject({ pushServerId: 'srv-manual' });
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a notification tap switches to the saved instance that sent it', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      await upsertMobileConnection({
        label: 'Server B', serverId: 'srv-b',
        candidates: [{ kind: 'direct', url: 'https://b.example' }], clientToken: 'token-b',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://a.example', runtimeKey: 'server:srv-a', clientToken: 'token-a' });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.startsWith('https://b.example/health')) return Response.json({ status: 'ok', serverId: 'srv-b' });
        if (url.startsWith('https://b.example/auth/session')) return Response.json({ authenticated: true, scope: 'client' });
        return Response.json({ ok: true });
      });
      try {
        expect(await switchToSavedInstance('srv-b')).toBe('switched');
        expect(getRuntimeApiBaseUrl()).toBe('https://b.example');
        expect(getRuntimeKey()).toBe('server:srv-b');
        expect(await switchToSavedInstance('srv-b')).toBe('active');
        expect(await switchToSavedInstance('missing')).toBe('unavailable');
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a tap on the active server\'s own notification lets a running resume finish its server check', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://a.example', runtimeKey: 'server:srv-a', clientToken: 'token-a' });
      let healthAsked = () => {};
      const asked = new Promise<void>((resolve) => { healthAsked = resolve; });
      let answerHealth = () => {};
      const answered = new Promise<void>((resolve) => { answerHealth = resolve; });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        if (new URL(String(input)).pathname !== '/health') return Response.json({ authenticated: true, scope: 'client' });
        healthAsked();
        await answered;
        return Response.json({ status: 'ok', serverId: 'srv-other' });
      });
      try {
        const resumed = resumeMobileConnection(true, () => true);
        await asked;
        expect(await switchToSavedInstance('srv-a')).toBe('active');
        answerHealth();
        expect(await resumed).toBe('identity-mismatch');
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a tap on the active server\'s own notification does not end a resume whose server check failed', async () => {
    try {
      installTestWindow();
      const timer = window.setTimeout;
      Object.defineProperty(window, 'setTimeout', { value: (handler: () => void, delay?: number, ...args: unknown[]) => timer(handler, delay === 4000 || delay === 10000 ? 0 : delay, ...args) });
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://a.example', runtimeKey: 'server:srv-a', clientToken: 'token-a' });
      let healthChecks = 0;
      let healthAsked = () => {};
      const asked = new Promise<void>((resolve) => { healthAsked = resolve; });
      let answerHealth = () => {};
      const answered = new Promise<void>((resolve) => { answerHealth = resolve; });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        if (new URL(String(input)).pathname !== '/health') return Response.json({ authenticated: true, scope: 'client' });
        healthChecks += 1;
        if (healthChecks > 1) return Response.json({ status: 'ok', serverId: 'srv-other' });
        healthAsked();
        await answered;
        return new Response(null, { status: 503 });
      });
      try {
        const resumed = resumeMobileConnection(true, () => true);
        await asked;
        expect(await switchToSavedInstance('srv-a')).toBe('active');
        answerHealth();
        expect(await resumed).toBe('identity-mismatch');
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a tap on the active server\'s own notification does not apply a late check of a route the app already left', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }, { kind: 'direct', url: 'https://a-fallback.example' }], clientToken: 'token-a',
      });
      const runtimeKey = secureTokenKeyOf(readConnections()[0]!);
      switchRuntimeEndpoint({ apiBaseUrl: 'https://a.example', runtimeKey, clientToken: 'token-a' });
      let healthAsked = () => {};
      const asked = new Promise<void>((resolve) => { healthAsked = resolve; });
      let answerHealth = () => {};
      const answered = new Promise<void>((resolve) => { answerHealth = resolve; });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(String(input));
        if (url.pathname !== '/health') return Response.json({ authenticated: true, scope: 'client' });
        if (url.host !== 'a.example') return Response.json({ status: 'ok', serverId: 'srv-a' });
        healthAsked();
        await answered;
        return Response.json({ status: 'ok', serverId: 'srv-other' });
      });
      try {
        const reprobe = reprobeActiveConnection({ warm: true });
        await asked;
        switchRuntimeEndpoint({ apiBaseUrl: 'https://a-fallback.example', runtimeKey, clientToken: 'token-a' });
        expect(await switchToSavedInstance('srv-a')).toBe('active');
        answerHealth();
        expect(await reprobe).toBe('unchanged');
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a tap on the active server\'s own notification cancels a fallback but keeps the failed check of the address in use', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }, { kind: 'direct', url: 'https://a-fallback.example' }], clientToken: 'token-a',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://a.example', runtimeKey: 'server:srv-a', clientToken: 'token-a' });
      let fallbackAsked = () => {};
      const asked = new Promise<void>((resolve) => { fallbackAsked = resolve; });
      let answerFallback = () => {};
      const answered = new Promise<void>((resolve) => { answerFallback = resolve; });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(String(input));
        if (url.pathname !== '/health') return Response.json({ authenticated: true, scope: 'client' });
        if (url.host === 'a.example') return Response.json({ status: 'ok', serverId: 'srv-other' });
        fallbackAsked();
        await answered;
        return Response.json({ status: 'ok', serverId: 'srv-a' });
      });
      try {
        const resumed = resumeMobileConnection(true, () => true);
        await asked;
        expect(await switchToSavedInstance('srv-a')).toBe('active');
        answerFallback();
        expect(await resumed).toBe('identity-mismatch');
        expect(getRuntimeApiBaseUrl()).toBe('https://a.example');
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a tap on another server\'s notification cancels a running server check even when that switch fails first', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({ label: 'Server A', serverId: 'srv-a', candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a' });
      await upsertMobileConnection({ label: 'Server B', serverId: 'srv-b', candidates: [{ kind: 'direct', url: 'https://b.example' }], clientToken: 'token-b' });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://a.example', runtimeKey: 'server:srv-a', clientToken: 'token-a' });
      let healthAsked = () => {};
      const asked = new Promise<void>((resolve) => { healthAsked = resolve; });
      let answerHealth = () => {};
      const answered = new Promise<void>((resolve) => { answerHealth = resolve; });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(String(input));
        if (url.host === 'b.example') return new Response(null, { status: 503 });
        if (url.pathname !== '/health') return Response.json({ authenticated: true, scope: 'client' });
        healthAsked();
        await answered;
        return Response.json({ status: 'ok', serverId: 'srv-other' });
      });
      try {
        const resumed = resumeMobileConnection(true, () => true);
        await asked;
        expect(await switchToSavedInstance('srv-b')).toBe('unavailable');
        answerHealth();
        expect(await resumed).toBe('unchanged');
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a held tap\'s server counts as left only when the active saved server is known to be another one', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({ label: 'Server A', serverId: 'srv-a', candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a' });
      await upsertMobileConnection({ label: 'Server A, second entry', pushServerId: 'srv-a', candidates: [{ kind: 'direct', url: 'https://a2.example' }], clientToken: 'token-a2' });
      await upsertMobileConnection({ label: 'Server B', serverId: 'srv-b', candidates: [{ kind: 'direct', url: 'https://b.example' }], clientToken: 'token-b' });
      await upsertMobileConnection({ label: 'Unverified', candidates: [{ kind: 'direct', url: 'https://unverified.example' }], clientToken: 'token-u' });
      await upsertMobileConnection({ label: 'Account machine', serverId: 'srv-new', instanceId: 'machine-1', candidates: [{ kind: 'direct', url: 'https://machine.example' }], clientToken: 'token-m' });
      const connectTo = (label: string) => {
        const entry = readConnections().find((connection) => connection.label === label);
        if (!entry || entry.candidates[0]?.kind !== 'direct') throw new Error(`no ${label}`);
        switchRuntimeEndpoint({ apiBaseUrl: entry.candidates[0].url, runtimeKey: secureTokenKeyOf(entry) });
      };
      const tap = { serverId: 'srv-a' };

      connectTo('Server A');
      expect(activeServerIsNot(tap)).toBe(false);
      connectTo('Server A, second entry');
      expect(activeServerIsNot(tap)).toBe(false);
      connectTo('Unverified');
      expect(activeServerIsNot(tap)).toBe(false);
      connectTo('Server B');
      expect(activeServerIsNot(tap)).toBe(true);
      connectTo('Account machine');
      expect(activeServerIsNot({ serverId: 'srv-old', instanceId: 'machine-1' })).toBe(false);
      expect(activeServerIsNot({ serverId: 'srv-old', instanceId: 'machine-2' })).toBe(true);
      window.localStorage.setItem(STORAGE_KEY, '{');
      expect(activeServerIsNot(tap)).toBe(false);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      restoreGlobals();
    }
  });

  test('a tap on the active server\'s own notification still stops an auto-connect to another server', async () => {
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server B', serverId: 'srv-b',
        candidates: [{ kind: 'direct', url: 'https://b.example' }], clientToken: 'token-b',
      });
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      let healthAsked = () => {};
      const asked = new Promise<void>((resolve) => { healthAsked = resolve; });
      let answerHealth = () => {};
      const answered = new Promise<void>((resolve) => { answerHealth = resolve; });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(String(input));
        if (url.pathname !== '/health') return Response.json({ authenticated: true, scope: 'client' });
        if (url.origin === 'https://a.example') {
          healthAsked();
          await answered;
        }
        return Response.json({ status: 'ok', serverId: url.origin === 'https://a.example' ? 'srv-a' : 'srv-b' });
      });
      try {
        const connecting = autoConnectLastInstance();
        await asked;
        switchRuntimeEndpoint({ apiBaseUrl: 'https://b.example', runtimeKey: 'server:srv-b', clientToken: 'token-b' });
        expect(await switchToSavedInstance('srv-b')).toBe('active');
        answerHealth();
        expect(await connecting).toEqual({ status: 'no-candidate' });
        expect(getRuntimeKey()).toBe('server:srv-b');
      } finally {
        fetchSpy.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });

  test('a cross-server notification tap guards an active dirty fullscreen extension page before switching runtimes', async () => {
    const token = Symbol('dirty-cross-server');
    try {
      installTestWindow();
      await upsertMobileConnection({
        label: 'Server A', serverId: 'srv-a',
        candidates: [{ kind: 'direct', url: 'https://a.example' }], clientToken: 'token-a',
      });
      await upsertMobileConnection({
        label: 'Server B', serverId: 'srv-b',
        candidates: [{ kind: 'direct', url: 'https://b.example' }], clientToken: 'token-b',
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://a.example', runtimeKey: 'server:srv-a', clientToken: 'token-a' });
      useUIStore.setState({ openGuestPageId: 'dirty-page' });
      setGuestPageDirty(token, { guestId: 'dirty-page', runtimeKey: 'server:srv-a', dirty: true, reason: 'Unsaved draft' });

      const fetched: string[] = [];
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        fetched.push(url);
        if (url.startsWith('https://b.example/health')) return Response.json({ status: 'ok', serverId: 'srv-b' });
        if (url.startsWith('https://b.example/auth/session')) return Response.json({ authenticated: true, scope: 'client' });
        return Response.json({ ok: true });
      });
      try {
        // Same-server notification does not prompt or switch.
        expect(await switchToNotifiedInstance({ serverId: 'srv-a' })).toBe('active');
        expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();

        const waitForPendingLeave = () => new Promise<void>((resolve) => {
          if (useGuestPageDirtyStore.getState().pendingLeave) { resolve(); return; }
          const unsub = useGuestPageDirtyStore.subscribe((state) => {
            if (state.pendingLeave) { unsub(); resolve(); }
          });
        });

        // Cross-server notification asks first; Stay preserves current runtime, dirty page, and sends no switch request.
        const stayed = switchToNotifiedInstance({ serverId: 'srv-b', instanceId: 'inst-b' });
        await waitForPendingLeave();
        expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
        cancelGuestPageLeave();
        expect(await stayed).toBe('unavailable');
        expect(getRuntimeKey()).toBe('server:srv-a');
        expect(useUIStore.getState().openGuestPageId).toBe('dirty-page');
        expect(fetched.filter((url) => url.startsWith('https://b.example'))).toEqual([]);

        // Confirming Leave proceeds with switching to Server B.
        const left = switchToNotifiedInstance({ serverId: 'srv-b' });
        await waitForPendingLeave();
        expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('dirty-page');
        confirmGuestPageLeave();
        expect(await left).toBe('switched');
        expect(getRuntimeKey()).toBe('server:srv-b');
      } finally {
        fetchSpy.mockRestore();
        clearGuestPageDirty(token);
        cancelGuestPageLeave();
        useUIStore.setState({ openGuestPageId: null });
        switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
      }
    } finally {
      restoreGlobals();
    }
  });
});
