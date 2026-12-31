import { expect, test } from 'bun:test';
import type { DesktopSettings } from '@/lib/desktop';
import { getRuntimeKey, initializeRuntimeEndpoint, MOBILE_DISCONNECTED_RUNTIME_KEY, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';

/**
 * The mobile app starts with the folder saved on the phone and no server. The stores, the app-wide
 * reset and the client are real, with only `fetch` stubbed. Stores read storage when they load, so
 * they are imported after the environment exists.
 */

type Server = { folders: string[]; saved: DesktopSettings };

const PROJECT_A = '/home/a/proj';
const PROJECT_B = '/home/b/own';
const environment = directoryEnvironment({ home: '/home/a', lastDirectory: PROJECT_A });
Object.assign(window, { Capacitor: { isNativePlatform: () => true } });
const nativeEvent = globalThis.Event;
globalThis.Event = window.Event;
environment.cleanup(() => { globalThis.Event = nativeEvent; });
environment.storage.setItem('lastDirectoryOwner', 'server:a');
initializeRuntimeEndpoint();

const servers = new Map<string, Server>();
const writes: Array<{ server: string; changes: DesktopSettings }> = [];
const serverOf = (url: URL) => servers.get(url.hostname);

environment.respondSettings(async (url, init) => {
  const server = serverOf(url);
  if (!server) return Response.json({}, { status: 503 });
  if (init?.method === 'PUT') {
    const changes: DesktopSettings = JSON.parse(String(init.body));
    writes.push({ server: url.hostname, changes });
    Object.assign(server.saved, changes);
  }
  return Response.json(server.saved);
});
environment.respond(async (url, init) => {
  const server = serverOf(url);
  if (!server) return Response.json({}, { status: 503 });
  const name = url.hostname.split('.')[0];
  if (url.pathname === '/api/fs/home') return Response.json({ home: `/home/${name}`, chatsRoot: `/home/${name}/chats` });
  if (url.pathname === '/api/fs/directory-stats') {
    const { paths }: { paths: string[] } = JSON.parse(String(init?.body));
    return Response.json({ results: paths.map((path) => ({ path, isDirectory: server.folders.includes(path), reason: 'not-found' })) });
  }
  if (url.pathname === '/api/agent') return Response.json({ _tag: 'LocationNotFoundError', message: 'Location not found' }, { status: 404 });
  return Response.json({}, { status: 404 });
});

const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { opencodeClient } = await import('@/lib/opencode/client');
const { installRuntimeEndpointReset } = await import('./runtimeEndpointReset');
const { installRuntimeFetchBridge } = await import('@/lib/runtime-fetch');
environment.cleanup(installRuntimeEndpointReset());

const settle = async () => {
  for (let round = 0; round < 5; round += 1) await environment.settle();
};
const connect = async (name: string, server: Server) => {
  servers.set(`${name}.test`, server);
  writes.length = 0;
  switchRuntimeEndpoint({ apiBaseUrl: `https://${name}.test`, runtimeKey: `server:${name}` });
  await settle();
};
const directory = () => useDirectoryStore.getState().currentDirectory;
const folderWrites = () => writes.filter(({ changes }) => 'lastDirectory' in changes);

/** The state a new launch without a server starts in: the saved folder, and no server's memory of it. */
const relaunch = async (saved: string, owner: string | null) => {
  switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: MOBILE_DISCONNECTED_RUNTIME_KEY });
  await settle();
  environment.storage.setItem('lastDirectory', saved);
  if (owner) environment.storage.setItem('lastDirectoryOwner', owner);
  else environment.storage.removeItem('lastDirectoryOwner');
  opencodeClient.setDirectory(saved);
  useDirectoryStore.setState({ currentDirectory: saved, directoryHistory: [saved], historyIndex: 0, hasPersistedDirectory: true, isHomeReady: true });
};

test('A unreachable, B chosen: a folder missing on B leaves the one saved there alone', async () => {
  await settle();
  expect(getRuntimeKey()).toBe('url:default');
  expect(directory()).toBe(PROJECT_A);

  const saved = { lastDirectory: PROJECT_B };
  await connect('b', { folders: ['/home/b/chats', PROJECT_B], saved });
  expect(directory()).toBe('/home/b/chats');
  expect(folderWrites()).toEqual([]);
  expect(saved.lastDirectory).toBe(PROJECT_B);
});

test('A unreachable, B chosen: the same path on B is not opened as if it were its own', async () => {
  await relaunch(PROJECT_A, 'server:a');
  const saved = { lastDirectory: PROJECT_B };
  await connect('b2', { folders: ['/home/b2/chats', PROJECT_A, PROJECT_B], saved });
  expect(directory()).toBe('/home/b2/chats');
  expect(folderWrites()).toEqual([]);
  expect(saved.lastDirectory).toBe(PROJECT_B);
});

test('a server without a chats folder yet keeps its saved folder', async () => {
  await relaunch(PROJECT_A, 'server:a');
  const saved = { lastDirectory: PROJECT_B };
  await connect('b3', { folders: [PROJECT_B], saved });
  expect(directory()).toBe('/home/b3/chats');
  expect(folderWrites()).toEqual([]);
  expect(saved.lastDirectory).toBe(PROJECT_B);
});

test('the first launch after the update has no owner and writes no folder to the server', async () => {
  await relaunch(PROJECT_A, null);
  const saved = { lastDirectory: PROJECT_B };
  await connect('first', { folders: ['/home/first/chats', PROJECT_A], saved });
  expect(directory()).toBe('/home/first/chats');
  expect(folderWrites()).toEqual([]);
  expect(environment.storage.getItem('lastDirectory')).toBe(PROJECT_B);
  expect(environment.storage.getItem('lastDirectoryOwner')).toBe('server:first');
});

test('reconnecting to the same server keeps its folder, also after the connect screen', async () => {
  const server = { folders: ['/home/same/chats', PROJECT_A], saved: { lastDirectory: PROJECT_A } };
  await relaunch(PROJECT_A, 'server:same');
  await connect('same', server);
  expect(directory()).toBe(PROJECT_A);

  await relaunch(PROJECT_A, 'server:same2');
  switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: 'url:default' });
  await settle();
  expect(directory()).toBe(PROJECT_A);
  await connect('same2', { folders: ['/home/same2/chats', PROJECT_A], saved: { lastDirectory: PROJECT_A } });
  expect(directory()).toBe(PROJECT_A);
});

test('a folder saved again without a server keeps its owner, and another folder has none', async () => {
  await relaunch(PROJECT_A, 'server:keep');
  useDirectoryStore.getState().setDirectory(PROJECT_A);
  await settle();
  expect(environment.storage.getItem('lastDirectoryOwner')).toBe('server:keep');

  useDirectoryStore.getState().setDirectory('/elsewhere');
  await settle();
  expect(environment.storage.getItem('lastDirectory')).toBe('/elsewhere');
  expect(environment.storage.getItem('lastDirectoryOwner')).toBeNull();
});

test('a folder saved again just before connecting is not written to the server the phone connects to', async () => {
  const pageFetch = globalThis.fetch;
  window.fetch = pageFetch;
  installRuntimeFetchBridge();
  globalThis.fetch = window.fetch;
  environment.cleanup(() => { globalThis.fetch = pageFetch; });
  await relaunch(PROJECT_A, 'server:late-a');
  useDirectoryStore.getState().setDirectory(PROJECT_A);
  const saved = { lastDirectory: PROJECT_B };
  await connect('late', { folders: ['/home/late/chats', PROJECT_A, PROJECT_B], saved });
  expect(folderWrites()).toEqual([]);
  expect(saved.lastDirectory).toBe(PROJECT_B);
});

test('a web or desktop window keeps its folder when it connects from no server', async () => {
  await relaunch(PROJECT_A, null);
  Object.assign(window, { Capacitor: undefined });
  try {
    await connect('desktop', { folders: ['/home/desktop/chats', PROJECT_A], saved: { lastDirectory: PROJECT_A } });
    expect(directory()).toBe(PROJECT_A);
  } finally {
    Object.assign(window, { Capacitor: { isNativePlatform: () => true } });
  }
});
