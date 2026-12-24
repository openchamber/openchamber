import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { RuntimeAPIs } from '@/lib/api/types';

/**
 * The phone app on real modules, with only the network stubbed. Stores read
 * storage when they load, so every module is imported after the window exists.
 */

// Loading the whole app takes seconds on a busy machine.
setDefaultTimeout(60_000);

const SERVER_A = 'https://a.example';
const SERVER_B = 'https://b.example';
// Exists on both servers.
const SHARED_DIRECTORY = '/work/shared';
const CHATS_B = '/home/b/chats';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();
let root: Root;

const answer = async (input: RequestInfo | URL): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : input, 'http://localhost');
  if (url.pathname === '/api/opencode/compatibility') {
    const compatible = url.origin !== SERVER_A;
    return Response.json({
      state: compatible ? 'compatible' : 'incompatible', version: compatible ? '2.0.14' : '1.18.30', installation: 'managed', canInstall: false,
    });
  }
  if (url.pathname === '/api/fs/home' && url.origin === SERVER_A) return Response.json({ home: '/home/a', chatsRoot: '/home/a/chats' });
  if (url.pathname === '/api/fs/home' && url.origin === SERVER_B) return Response.json({ home: '/home/b', chatsRoot: CHATS_B });
  return new Response(null, { status: 404 });
};

const load = async () => {
  const [{ MobileApp }, { I18nProvider }, { ThemeSystemProvider }, { useDirectoryStore }, runtime] = await Promise.all([
    import('./MobileApp'), import('@/lib/i18n'), import('@/contexts/ThemeSystemContext'), import('@/stores/useDirectoryStore'), import('@/lib/runtime-switch'),
  ]);
  return { MobileApp, I18nProvider, ThemeSystemProvider, useDirectoryStore, ...runtime };
};
let app: Awaited<ReturnType<typeof load>>;

beforeAll(async () => {
  // Capacitor's own hook: a native platform that is neither iOS nor Android runs the plugins' web code.
  Object.assign(dom, { Capacitor: {}, CapacitorCustomPlatform: { name: 'test', plugins: {} } });
  dom.localStorage.setItem('lastDirectory', SHARED_DIRECTORY);
  dom.localStorage.setItem('lastDirectoryOwner', 'server:a');
  dom.localStorage.setItem('homeDirectory', '/home/a');
  const missing = Object.entries(Object.getOwnPropertyDescriptors(dom))
    .filter(([name]) => !(name in globalThis) && /^[A-Za-z]/.test(name))
    .map(([name, descriptor]): [string, unknown] => [name, descriptor.get ? descriptor.get.call(dom) : descriptor.value]);
  const replaced = {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Event: dom.Event, CustomEvent: dom.CustomEvent, fetch: answer,
  };
  for (const [name, value] of [...missing, ...Object.entries(replaced)]) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  app = await load();
});

afterAll(async () => {
  root.unmount();
  await dom.happyDOM.close();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const shown = (container: HTMLElement, matches: (button: HTMLButtonElement) => boolean) => new Promise<HTMLButtonElement>((resolve) => {
  const observer = new MutationObserver(() => {
    const button = Array.from(container.querySelectorAll('button')).find(matches);
    if (!button) return;
    observer.disconnect();
    resolve(button);
  });
  observer.observe(container, { childList: true, subtree: true });
});

test('a server left from the compatibility page keeps its directory to itself', async () => {
  const { MobileApp, I18nProvider, ThemeSystemProvider, useDirectoryStore, getRuntimeKey, MOBILE_DISCONNECTED_RUNTIME_KEY, subscribeRuntimeEndpointChanged, switchRuntimeEndpoint } = app;
  const directory = () => useDirectoryStore.getState().currentDirectory;
  const homeKnown = () => new Promise<void>((resolve) => {
    if (useDirectoryStore.getState().isHomeReady) return resolve();
    const stop = useDirectoryStore.subscribe((state) => { if (state.isHomeReady) { stop(); resolve(); } });
  });
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  // SAFETY: the start, server list and compatibility screens call no runtime API.
  const apis = {} as RuntimeAPIs;
  const serverList = shown(container, () => true);
  root.render(<I18nProvider><ThemeSystemProvider><MobileApp apis={apis} /></ThemeSystemProvider></I18nProvider>);
  await serverList;

  // Cold launch: the first connection keeps the directory this phone saved on that server.
  const compatibilityPage = shown(container, (button) => button.textContent === 'Use another server');
  switchRuntimeEndpoint({ apiBaseUrl: SERVER_A, clientToken: null, runtimeKey: 'server:a' });
  const leave = await compatibilityPage;
  expect(directory()).toBe(SHARED_DIRECTORY);

  const left = new Promise<void>((resolve) => {
    const stop = subscribeRuntimeEndpointChanged(() => { stop(); resolve(); });
  });
  leave.click();
  await left;
  expect(getRuntimeKey()).toBe(MOBILE_DISCONNECTED_RUNTIME_KEY);

  switchRuntimeEndpoint({ apiBaseUrl: SERVER_B, clientToken: null, runtimeKey: 'server:b' });
  await homeKnown();
  expect(directory()).toBe(CHATS_B);

  switchRuntimeEndpoint({ apiBaseUrl: SERVER_A, clientToken: null, runtimeKey: 'server:a' });
  expect(directory()).toBe(SHARED_DIRECTORY);
});
