import { describe, expect, test } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const runtimeConfigPath = fileURLToPath(new URL('./runtimeConfig.ts', import.meta.url));
const runtimeFetchPath = fileURLToPath(new URL('../../ui/src/lib/runtime-fetch.ts', import.meta.url));
const runtimeSwitchPath = fileURLToPath(new URL('../../ui/src/lib/runtime-switch.ts', import.meta.url));

const subprocessOutcomeSchema = z.object({
  requests: z.array(z.object({
    url: z.string(),
    origin: z.string(),
    authorization: z.string().nullable(),
    headers: z.record(z.string(), z.string()),
  })),
  runtimeApiBaseUrl: z.string().optional(),
  runtimeKey: z.string().optional(),
  desktopHostsGetCalls: z.number().optional(),
});

type SubprocessOutcome = z.infer<typeof subprocessOutcomeSchema>;

const runFreshModuleGraph = (scenarioBody: string): SubprocessOutcome => {
  const script = `
    (async () => {
      const recorded = [];
      const originalSetTimeout = globalThis.setTimeout.bind(globalThis);
      const nativeFetch = async (input, init) => {
        const base = globalThis.window?.location?.origin && /^https?:\\/\\//.test(globalThis.window.location.origin)
          ? globalThis.window.location.origin
          : undefined;
        const req = typeof input === 'string' && base && input.startsWith('/')
          ? new Request(new URL(input, base), init)
          : new Request(input, init);
        const headers = {};
        req.headers.forEach((v, k) => { headers[k] = v; });
        recorded.push({
          url: req.url,
          origin: new URL(req.url).origin,
          authorization: req.headers.get('authorization'),
          headers,
        });
        return Response.json({ token: 'minted', expiresIn: 60_000, home: '/tmp' });
      };
      globalThis.fetch = nativeFetch;
      const flush = async () => {
        for (let i = 0; i < 8; i += 1) {
          await Promise.resolve();
        }
        await new Promise((resolve) => originalSetTimeout(resolve, 10));
      };
      const runtimeConfigPath = ${JSON.stringify(runtimeConfigPath)};
      const runtimeFetchPath = ${JSON.stringify(runtimeFetchPath)};
      const runtimeSwitchPath = ${JSON.stringify(runtimeSwitchPath)};
      const result = await (async () => {
        ${scenarioBody}
      })();
      process.stdout.write('__OC_RESULT__' + JSON.stringify({ requests: recorded, ...result }));
      process.exit(0);
    })().catch((error) => {
      console.error(error);
      process.exit(1);
    });
  `;
  const bunBin = 'bun' in process.versions ? process.execPath : 'bun';
  const proc = spawnSync(bunBin, ['-e', script], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  if (proc.status !== 0) {
    throw new Error(`Fresh-module scenario failed (exit ${proc.status}):\n${proc.stderr}`);
  }
  const stdout = proc.stdout ?? '';
  const marker = '__OC_RESULT__';
  const index = stdout.lastIndexOf(marker);
  if (index === -1) {
    throw new Error(`Missing result marker in stdout:\n${stdout}`);
  }
  return subprocessOutcomeSchema.parse(JSON.parse(stdout.slice(index + marker.length).trim()));
};

describe('createConfiguredWebAPIs cross-host credential isolation on fresh module graph', () => {
  test('never sends creation-time host A token or headers during module evaluation or bootstrap when reloaded on tokenless direct host B', () => {
    const { requests } = runFreshModuleGraph(`
      const win = {
        location: { origin: 'openchamber-ui://app', search: '' },
        fetch: globalThis.fetch,
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => true,
        __OPENCHAMBER_WINDOW_RUNTIME__: {
          localOrigin: 'http://127.0.0.1:4100',
          apiBaseUrl: 'https://host-b.example',
          clientToken: '',
          requestHeaders: {},
          relayHostId: '',
          runtimeKey: 'host:host-b',
          explicitRuntime: true,
        },
      };
      win.parent = win;
      for (const [key, value] of Object.entries({
        __OPENCHAMBER_LOCAL_ORIGIN__: 'http://127.0.0.1:4100',
        __OPENCHAMBER_API_BASE_URL__: 'http://127.0.0.1:4100',
        __OPENCHAMBER_CLIENT_TOKEN__: 'host-a-secret-token',
        __OPENCHAMBER_RUNTIME_HEADERS__: { 'X-Host-A': 'host-a-secret-header' },
      })) {
        Object.defineProperty(win, key, { value, writable: false, configurable: true, enumerable: true });
      }
      Object.defineProperty(globalThis, 'window', { configurable: true, value: win });

      const { createConfiguredWebAPIs } = await import(runtimeConfigPath);
      await flush();
      createConfiguredWebAPIs();
      await flush();
      return {};
    `);

    const leakedToHostA = requests.filter((req) => req.origin === 'http://127.0.0.1:4100');
    expect(leakedToHostA).toHaveLength(0);
    const hostBRequests = requests.filter((req) => req.origin === 'https://host-b.example');
    expect(hostBRequests.length).toBeGreaterThan(0);
    for (const req of hostBRequests) {
      expect(req.authorization).toBeNull();
      expect(req.headers['x-host-a']).toBeUndefined();
    }
  });

  test('never sends paired credentials or requests to Local during module evaluation or after relay restore rejects', () => {
    const { requests, runtimeApiBaseUrl, desktopHostsGetCalls } = runFreshModuleGraph(`
      let desktopHostsGetCalls = 0;
      const win = {
        location: { origin: 'openchamber-ui://app', search: '' },
        fetch: globalThis.fetch,
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => true,
        __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
        __OPENCHAMBER_DESKTOP__: {
          invoke: async (cmd) => {
            if (cmd === 'desktop_hosts_get') {
              desktopHostsGetCalls += 1;
              throw new Error('relay config unavailable');
            }
            return null;
          },
        },
        __OPENCHAMBER_WINDOW_RUNTIME__: {
          localOrigin: 'http://127.0.0.1:4100',
          apiBaseUrl: 'http://127.0.0.1:4100',
          clientToken: 'relay-b-secret-token',
          requestHeaders: { 'X-Relay-B': 'relay-b-header' },
          relayHostId: 'remote-relay',
          runtimeKey: 'host:remote-relay',
          explicitRuntime: true,
        },
      };
      win.parent = win;
      for (const [key, value] of Object.entries({
        __OPENCHAMBER_LOCAL_ORIGIN__: 'http://127.0.0.1:4100',
        __OPENCHAMBER_API_BASE_URL__: 'http://127.0.0.1:4100',
        __OPENCHAMBER_CLIENT_TOKEN__: 'host-a-secret-token',
        __OPENCHAMBER_RUNTIME_HEADERS__: { 'X-Host-A': 'host-a-secret-header' },
      })) {
        Object.defineProperty(win, key, { value, writable: false, configurable: true, enumerable: true });
      }
      Object.defineProperty(globalThis, 'window', { configurable: true, value: win });

      const { createConfiguredWebAPIs, getDesktopRelayRestoreReady } = await import(runtimeConfigPath);
      const { runtimeFetch } = await import(runtimeFetchPath);
      const { getRuntimeApiBaseUrl, switchRuntimeEndpoint } = await import(runtimeSwitchPath);
      await flush();

      createConfiguredWebAPIs();
      await getDesktopRelayRestoreReady();
      await flush();
      await runtimeFetch('/auth/session').catch(() => {});
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: 'host:remote-relay' });
      await runtimeFetch('/auth/session').catch(() => {});
      return { runtimeApiBaseUrl: getRuntimeApiBaseUrl(), desktopHostsGetCalls };
    `);

    expect(desktopHostsGetCalls).toBeGreaterThan(0);
    expect(requests).toHaveLength(0);
    expect(runtimeApiBaseUrl).toBe('');
  });

  test('server-served relay window never sends relative /auth/session or module-eval requests to Local before or after relay restore times out', () => {
    const { requests, runtimeApiBaseUrl, desktopHostsGetCalls } = runFreshModuleGraph(`
      let desktopHostsGetCalls = 0;
      const timers = [];
      const win = {
        location: { origin: 'http://127.0.0.1:4100', href: 'http://127.0.0.1:4100/', search: '' },
        fetch: globalThis.fetch,
        setTimeout: (fn, delay) => {
          if (delay === 10_000) {
            timers.push(fn);
            return timers.length;
          }
          return globalThis.setTimeout(fn, delay);
        },
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => true,
        __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
        __OPENCHAMBER_DESKTOP__: {
          invoke: (cmd) => {
            if (cmd === 'desktop_hosts_get') {
              desktopHostsGetCalls += 1;
              return new Promise(() => {});
            }
            return Promise.resolve(null);
          },
        },
      };
      win.parent = win;
      for (const [key, value] of Object.entries({
        __OPENCHAMBER_LOCAL_ORIGIN__: 'http://127.0.0.1:4100',
        __OPENCHAMBER_API_BASE_URL__: 'http://127.0.0.1:4100',
        __OPENCHAMBER_CLIENT_TOKEN__: 'paired-secret-token',
        __OPENCHAMBER_RUNTIME_HEADERS__: { 'X-Paired': 'paired-secret' },
        __OPENCHAMBER_RELAY_HOST_ID__: 'remote-relay',
        __OPENCHAMBER_EXPLICIT_RUNTIME__: true,
        __OPENCHAMBER_RUNTIME_KEY__: 'host:remote-relay',
      })) {
        Object.defineProperty(win, key, { value, writable: false, configurable: true, enumerable: true });
      }
      Object.defineProperty(globalThis, 'window', { configurable: true, value: win });

      const { createConfiguredWebAPIs, getDesktopRelayRestoreReady } = await import(runtimeConfigPath);
      const { runtimeFetch } = await import(runtimeFetchPath);
      const { getRuntimeApiBaseUrl } = await import(runtimeSwitchPath);
      await flush();

      createConfiguredWebAPIs();
      await flush();
      for (const fireTimeout of timers) fireTimeout();
      await getDesktopRelayRestoreReady();
      await flush();

      await runtimeFetch('/auth/session').catch(() => {});
      await win.fetch('/auth/session').catch(() => {});
      return { runtimeApiBaseUrl: getRuntimeApiBaseUrl(), desktopHostsGetCalls };
    `);

    expect(desktopHostsGetCalls).toBeGreaterThan(0);
    expect(requests).toHaveLength(0);
    expect(runtimeApiBaseUrl).toBe('');
  });

  test('server-served Electron window reads live Local snapshot over preload IPC instead of stale creation-time relayHostId', () => {
    const { requests, runtimeKey } = runFreshModuleGraph(`
      const win = {
        location: { origin: 'http://127.0.0.1:4100', href: 'http://127.0.0.1:4100/', search: '' },
        fetch: globalThis.fetch,
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => true,
        __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
        __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => ({
          localOrigin: 'http://127.0.0.1:4100',
          apiBaseUrl: 'http://127.0.0.1:4100',
          clientToken: 'local-token',
          requestHeaders: {},
          relayHostId: '',
          runtimeKey: 'local',
          explicitRuntime: true,
        }),
      };
      win.parent = win;
      for (const [key, value] of Object.entries({
        __OPENCHAMBER_LOCAL_ORIGIN__: 'http://127.0.0.1:4100',
        __OPENCHAMBER_API_BASE_URL__: 'http://127.0.0.1:4100',
        __OPENCHAMBER_RELAY_HOST_ID__: 'paired-host',
      })) {
        Object.defineProperty(win, key, { value, writable: false, configurable: true, enumerable: true });
      }
      Object.defineProperty(globalThis, 'window', { configurable: true, value: win });

      const { createConfiguredWebAPIs } = await import(runtimeConfigPath);
      const { getRuntimeKey } = await import(runtimeSwitchPath);
      createConfiguredWebAPIs();
      await flush();
      return { runtimeKey: getRuntimeKey() };
    `);

    expect(runtimeKey).toBe('local');
    expect(requests.some((req) => req.origin === 'http://127.0.0.1:4100' && req.authorization === 'Bearer local-token')).toBe(true);
  });

  test.each([
    { name: 'at launch, with a paired default host still to restore', runtimeKey: '', explicitRuntime: false },
    { name: 'after a trip to another host', runtimeKey: 'local', explicitRuntime: true },
  ])('a dev window on Local sends /auth and /api through its own Vite origin $name', (snapshot) => {
    const { requests, runtimeApiBaseUrl, runtimeKey } = runFreshModuleGraph(`
      const win = {
        location: { origin: 'http://127.0.0.1:5173', href: 'http://127.0.0.1:5173/', search: '' },
        fetch: globalThis.fetch,
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => true,
        __OPENCHAMBER_LOCAL_ORIGIN__: 'http://127.0.0.1:3901',
        __OPENCHAMBER_API_BASE_URL__: 'https://host-a.example',
        __OPENCHAMBER_CLIENT_TOKEN__: 'host-a-secret-token',
        __OPENCHAMBER_DESKTOP_BOOT_OUTCOME__: { target: 'remote', status: 'ok', hostId: 'paired', url: 'https://paired.example', localAvailable: true },
        __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => ({
          localOrigin: 'http://127.0.0.1:3901',
          apiBaseUrl: '',
          clientToken: '',
          requestHeaders: {},
          relayHostId: '',
          runtimeKey: ${JSON.stringify(snapshot.runtimeKey)},
          explicitRuntime: ${snapshot.explicitRuntime},
        }),
      };
      win.parent = win;
      Object.defineProperty(globalThis, 'window', { configurable: true, value: win });

      const { createConfiguredWebAPIs } = await import(runtimeConfigPath);
      const { runtimeFetch } = await import(runtimeFetchPath);
      const { getRuntimeApiBaseUrl, getRuntimeKey } = await import(runtimeSwitchPath);
      createConfiguredWebAPIs();
      await flush();
      await runtimeFetch('/auth/session');
      await runtimeFetch('/api/config/settings');
      return { runtimeApiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
    `);

    expect(runtimeApiBaseUrl).toBe('');
    expect(runtimeKey).toBe('local');
    const urls = requests.map((req) => req.url);
    expect(urls).toContain('http://127.0.0.1:5173/auth/session');
    expect(urls).toContain('http://127.0.0.1:5173/api/config/settings');
    for (const req of requests) {
      expect(req.origin).toBe('http://127.0.0.1:5173');
      expect(req.authorization).toBeNull();
    }
  });
});
