import { afterAll, afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
import type { DesktopHost } from './desktopHosts';
import { serveTestHttp } from './test-http-server';

const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
let hosts: DesktopHost[] = [];
const written: unknown[] = [];
const pageWindow = Object.assign(new EventTarget(), {
  location: { origin: 'http://localhost:5180', href: 'http://localhost:5180/' },
  __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
  __OPENCHAMBER_DESKTOP__: {
    invoke: async (command: string, args: unknown) => {
      if (command === 'desktop_hosts_get') return { hosts };
      written.push(args);
      return null;
    },
  },
});
Object.defineProperty(globalThis, 'window', { configurable: true, value: pageWindow });

const { runtimeFetch } = await import('./runtime-fetch');
const { refreshRuntimeUrlAuthToken, getRuntimeUrlAuthTokenSync } = await import('./runtime-auth');
const { switchRuntimeEndpoint } = await import('./runtime-switch');
const { recheckRuntimeServer, isOtherRuntimeServer, subscribeOtherRuntimeServer } = await import('./runtime-server-identity');
const { activateDesktopHost } = await import('./desktopHostActions');

const door = { 'X-Door': 'door-secret' };
let answering: string | null = 'box';
let status = 200;
let gateway: number | null = null;
let asked: string[] = [];
const server = await serveTestHttp((request, response) => {
  const login = [request.headers.authorization, request.headers['x-door']].filter(Boolean).join(' ');
  asked.push(`${request.url} ${login}`.trim());
  if (gateway !== null && !request.headers['x-door']) {
    response.writeHead(gateway, { location: `${url}/stolen` });
    response.end();
    return;
  }
  if (request.url === '/health') {
    response.statusCode = status;
    response.end(JSON.stringify(answering === null ? {} : { serverId: answering }));
    return;
  }
  if (!login) response.statusCode = 401;
  response.end(JSON.stringify({ token: 'url-token', expiresAt: Date.now() + 600_000 }));
});
const url = server.url.toString().replace(/\/$/, '');
const carryingLogin = () => asked.filter((line) => line.includes('saved-token') || line.includes('door-secret'));
const healthChecks = () => asked.filter((line) => line.startsWith('/health')).length;
const open = (serverId?: string) => switchRuntimeEndpoint({
  apiBaseUrl: url, clientToken: 'saved-token', requestHeaders: door, runtimeKey: 'host:box', serverId,
});

beforeEach(() => {
  answering = 'box';
  status = 200;
  gateway = null;
  asked = [];
  written.length = 0;
});
afterEach(() => {
  setSystemTime();
  Reflect.deleteProperty(pageWindow, '__OPENCHAMBER_WINDOW_RUNTIME__');
});
afterAll(() => {
  switchRuntimeEndpoint({ apiBaseUrl: '' });
  server.close();
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});

test('a window that starts on a saved address reads the expected machine from its settings', async () => {
  answering = 'other';
  Object.assign(pageWindow, {
    __OPENCHAMBER_WINDOW_RUNTIME__: { apiBaseUrl: url, clientToken: 'saved-token', requestHeaders: door, serverId: 'box' },
  });
  expect((await runtimeFetch(`${url}/api/projects`)).status).toBe(401);
  await expect(refreshRuntimeUrlAuthToken()).rejects.toThrow();
  expect(asked).toContain('/api/projects');
  expect(carryingLogin()).toEqual([]);
});

for (const [name, id] of [['another machine', 'other'], ['a server without a name', null]] as const) {
  test(`${name} at the saved address gets no request with the saved login`, async () => {
    answering = id;
    let told = 0;
    const stop = subscribeOtherRuntimeServer(() => { told += 1; });
    hosts = [{ id: 'box', label: 'Box', url, clientToken: 'saved-token', requestHeaders: door, serverId: 'box' }];
    await activateDesktopHost('box');
    expect((await runtimeFetch('/auth/session')).status).toBe(401);
    await expect(refreshRuntimeUrlAuthToken()).rejects.toThrow();
    stop();
    expect(asked).toContain('/auth/session');
    expect(asked.some((line) => line.startsWith('/auth/url-token'))).toBe(false);
    expect(carryingLogin()).toEqual([]);
    expect(told).toBe(1);
    expect(written).toEqual([]);
  });
}

test('the saved machine is asked once and then gets every request with the login', async () => {
  open('box');
  for (let count = 0; count < 5; count += 1) expect((await runtimeFetch('/api/projects')).status).toBe(200);
  expect(await refreshRuntimeUrlAuthToken()).toBe('url-token');
  expect(healthChecks()).toBe(1);
  expect(carryingLogin().length).toBeGreaterThanOrEqual(6);
});

for (const refusal of [401, 403, 302]) {
  test(`behind a gateway that answers ${refusal}, only the saved machine gets the token`, async () => {
    gateway = refusal;
    open('box');
    expect((await runtimeFetch('/api/projects')).status).toBe(200);
    expect(asked.filter((line) => line.startsWith('/health'))).toEqual(['/health', '/health door-secret']);
    expect(asked).toContain('/api/projects Bearer saved-token door-secret');
    expect(await refreshRuntimeUrlAuthToken()).toBe('url-token');

    for (const id of ['other', null]) {
      answering = id;
      asked = [];
      open('box');
      await runtimeFetch('/api/projects').catch(() => null);
      await expect(refreshRuntimeUrlAuthToken()).rejects.toThrow();
      expect(isOtherRuntimeServer()).toBe(true);
      expect(carryingLogin()).toEqual(['/health door-secret']);
    }
    expect(asked.some((line) => line.startsWith('/stolen'))).toBe(false);
  });
}

test('an entry without a machine name sends its login without asking', async () => {
  answering = 'other';
  open();
  expect((await runtimeFetch('/api/projects')).status).toBe(200);
  expect(healthChecks()).toBe(0);
});

for (const [name, interrupt] of [
  ['a dropped connection', () => recheckRuntimeServer()],
  ['the network coming back', () => { pageWindow.dispatchEvent(new Event('online')); }],
  ['sleep', () => { setSystemTime(new Date(Date.now() + 120_000)); }],
] as const) {
  test(`after ${name} an open window asks again before it sends the login`, async () => {
    open('box');
    await runtimeFetch('/api/projects');
    await refreshRuntimeUrlAuthToken();
    expect(getRuntimeUrlAuthTokenSync()).toBe('url-token');

    answering = 'other';
    asked = [];
    interrupt();
    expect(getRuntimeUrlAuthTokenSync()).toBe('');
    expect((await runtimeFetch('/api/projects')).status).toBe(401);
    expect(isOtherRuntimeServer()).toBe(true);
    expect(carryingLogin()).toEqual([]);

    answering = 'box';
    recheckRuntimeServer();
    expect((await runtimeFetch('/api/projects')).status).toBe(200);
  });
}

test('while the machine is unavailable the login stays here, and it works again once the machine answers', async () => {
  status = 503;
  open('box');
  await expect(runtimeFetch('/api/projects')).rejects.toThrow('did not answer');
  expect(isOtherRuntimeServer()).toBe(false);
  expect(asked.every((line) => line === '/health')).toBe(true);
  expect(written).toEqual([]);

  status = 200;
  expect((await runtimeFetch('/api/projects')).status).toBe(200);
});

test('a request that waited for the check never carries the next machine\'s login to the old address', async () => {
  const next = await serveTestHttp((_request, response) => response.end('{}'));
  try {
    open('box');
    const waiting = runtimeFetch('/api/projects');
    switchRuntimeEndpoint({ apiBaseUrl: next.url.toString(), clientToken: 'next-token', runtimeKey: 'host:next' });
    await expect(waiting).rejects.toThrow('server changed');
    expect(asked.some((line) => line.includes('next-token'))).toBe(false);
  } finally {
    next.close();
  }
});
