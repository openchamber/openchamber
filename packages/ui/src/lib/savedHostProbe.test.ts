import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import type { DesktopHost } from './desktopHosts';
import { editSavedDesktopHost, probeSavedDesktopHost } from './savedHostProbe';
import { serveTestHttp } from './test-http-server';

const probes: unknown[] = [];
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
let shellAnswer = 'ok';
const expectedIds: unknown[] = [];
const invoke = async (_command: string, { clientToken, expectedServerId }: { clientToken?: string; expectedServerId?: string }) => {
  probes.push(clientToken);
  expectedIds.push(expectedServerId);
  return { status: shellAnswer, latencyMs: 1 };
};
beforeAll(() => void Object.defineProperty(globalThis, 'window', { configurable: true, value: { __OPENCHAMBER_DESKTOP__: { invoke } } }));
afterAll(() => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});
afterEach(() => {
  probes.splice(0);
  expectedIds.splice(0);
  shellAnswer = 'ok';
});

const answeringAs = async <T>(serverId: string, run: (url: string, asked: string[]) => Promise<T>) => {
  const asked: string[] = [];
  const server = await serveTestHttp((request, response) => {
    asked.push(`${request.url} ${request.headers.authorization ?? ''}${request.headers['x-door'] ?? ''}`.trim());
    if (request.url !== '/health') response.statusCode = 404;
    response.end(JSON.stringify({ serverId }));
  });
  try {
    return await run(server.url.toString(), asked);
  } finally {
    server.close();
  }
};
const saved = (url: string): DesktopHost => ({ id: 'box', label: 'Box', url, clientToken: 'saved-token', serverId: 'box', requestHeaders: { 'X-Door': 'door' } });

test('a saved address with a query still asks who answers before it sends the token', async () => {
  await answeringAs('other', async (url, asked) => {
    expect((await probeSavedDesktopHost(saved(`${url}?x=1`), `${url}?x=1`)).status).toBe('auth');
    expect(asked).toEqual(['/health']);
    expect(probes).toEqual([]);
  });
});

test('after the address changes the old token stays with its own server, and a new token follows the one that answers', async () => {
  await answeringAs('other', async (url, asked) => {
    const host = saved('http://192.0.2.10:3000/');
    const edit = { label: 'Box', url, clientToken: host.clientToken, requestHeaders: host.requestHeaders };
    const moved = await editSavedDesktopHost(host, edit);
    expect(moved).toEqual({ ...host, url, apiUrl: url });
    expect(asked).toEqual([]);
    expect((await probeSavedDesktopHost(moved, url)).status).toBe('auth');
    expect(probes).toEqual([]);

    const renewed = await editSavedDesktopHost(host, { ...edit, clientToken: 'new-token' });
    expect(renewed.serverId).toBe('other');
    expect((await probeSavedDesktopHost(renewed, url)).status).toBe('ok');
    expect(probes).toEqual(['new-token']);
    expect(asked).toEqual(['/health', '/health', '/health']);
  });
});

test('a server without a name asks for sign-in, and an address this page cannot read is checked by the shell', async () => {
  await answeringAs('', async (url) => {
    expect((await probeSavedDesktopHost(saved(url), url)).status).toBe('auth');
  });
  expect(probes).toEqual([]);
  for (const [answer, shown] of [['unreachable', 'unreachable'], ['wrong-service', 'auth'], ['ok', 'ok']] as const) {
    shellAnswer = answer;
    expect((await probeSavedDesktopHost(saved('http://127.0.0.1:1/'), 'http://127.0.0.1:1/')).status).toBe(shown);
  }
  expect(expectedIds).toEqual(['box', 'box', 'box']);
});
