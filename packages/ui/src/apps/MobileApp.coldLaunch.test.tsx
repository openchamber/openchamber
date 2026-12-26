import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { RuntimeAPIs } from '@/lib/api/types';

/**
 * The phone app on real modules, with only the network stubbed: so
 * each connection attempt ends when the test says so.
 */

// Loading the whole app takes seconds on a busy machine.
setDefaultTimeout(60_000);

const SERVER = 'https://slow.example';
const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();
let root: Root;
let container: HTMLElement;
// The first probe asks through the native bridge and then the browser; both are refused at once.
let refusedProbes = 2;
let refuseHeldProbes: () => void = () => {};
let healthChecks = 0;
let openCodeHealth: 'held' | 'failing' | 'healthy' = 'held';
const probesRefused = new Promise<void>((resolve) => { refuseHeldProbes = resolve; });

const answer = async (input: RequestInfo | URL): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : input, 'http://localhost');
  if (url.pathname === '/api/opencode/health') {
    healthChecks += 1;
    return openCodeHealth === 'held' ? new Promise<Response>(() => {}) : Response.json({ healthy: openCodeHealth === 'healthy' }, { status: openCodeHealth === 'healthy' ? 200 : 503 });
  }
  if (url.pathname === '/health' && url.origin === SERVER) {
    if (refusedProbes <= 0) await probesRefused;
    refusedProbes -= 1;
    throw new TypeError('Failed to fetch');
  }
  return new Response(null, { status: 404 });
};

const load = async () => {
  const [{ MobileApp }, { I18nProvider }, { ThemeSystemProvider }, runtime, { useConfigStore }, { setNativeAppActive }] = await Promise.all([
    import('./MobileApp'), import('@/lib/i18n'), import('@/contexts/ThemeSystemContext'), import('@/lib/runtime-switch'), import('@/stores/useConfigStore'), import('@/lib/appActivity'),
  ]);
  return { setNativeAppActive, MobileApp, I18nProvider, ThemeSystemProvider, useConfigStore, ...runtime };
};
let app: Awaited<ReturnType<typeof load>>;

beforeAll(async () => {
  Object.assign(dom, { Capacitor: {}, CapacitorCustomPlatform: { name: 'test', plugins: {} } });
  dom.localStorage.setItem('openchamber.mobile.connections.v1', JSON.stringify([{ id: 'desk', label: 'Desk', candidates: [{ kind: 'direct', url: SERVER }], lastUsedAt: 1 }]));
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
  const { MobileApp, I18nProvider, ThemeSystemProvider } = app;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  // SAFETY: the start screens call no runtime API.
  const apis = {} as RuntimeAPIs;
  root.render(<I18nProvider><ThemeSystemProvider><MobileApp apis={apis} /></ThemeSystemProvider></I18nProvider>);
});

afterAll(async () => {
  root.unmount();
  await dom.happyDOM.close();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

/** Resolves with the first of `texts` to appear. */
const shown = (...texts: string[]) => new Promise<string>((resolve) => {
  const check = () => {
    const found = texts.find((text) => container.textContent?.includes(text));
    if (found === undefined) return false;
    observer.disconnect();
    resolve(found);
    return true;
  };
  const observer = new MutationObserver(check);
  if (!check()) observer.observe(container, { childList: true, subtree: true, characterData: true });
});

type ConfigState = ReturnType<typeof app.useConfigStore.getState>;
/** Resolves once the connection state matches. */
const reached = (matches: (state: ConfigState) => boolean) => new Promise<void>((resolve) => {
  if (matches(app.useConfigStore.getState())) return resolve();
  const stop = app.useConfigStore.subscribe((state) => {
    if (!matches(state)) return;
    stop();
    resolve();
  });
});

test('a launch keeps saying it connects until its longer attempt has failed too', async () => {
  expect(await shown('Connecting to device: Desk', "Couldn't reach Desk")).toBe('Connecting to device: Desk');
  refuseHeldProbes();
  await shown("Couldn't reach Desk");
});

test('the start screen calls the server unreachable only once its connection check has failed', async () => {
  const { useConfigStore, switchRuntimeEndpoint } = app;
  switchRuntimeEndpoint({ apiBaseUrl: SERVER, clientToken: null, runtimeKey: 'server:slow' });
  // The way out appears after a few seconds, while the check is still running.
  await shown('Use another server');
  expect(useConfigStore.getState().lastInitFailure).toBeNull();
  expect(container.textContent).not.toContain('Unable to reach server');
  useConfigStore.setState({ lastInitFailure: { step: 'serverUnreachable', message: null } });
  await shown('Unable to reach server');
});

test('a server that recovers after every launch check failed opens without a relaunch', async () => {
  const { useConfigStore, switchRuntimeEndpoint, setNativeAppActive } = app;
  openCodeHealth = 'failing';
  switchRuntimeEndpoint({ apiBaseUrl: 'https://recovering.example', clientToken: null, runtimeKey: 'server:recovering' });
  expect(useConfigStore.getState().lastInitFailure).toBeNull();
  await reached((state) => state.lastInitFailure !== null);
  await shown('Unable to reach server');

  // Nothing is asked while the app is in the background.
  setNativeAppActive(false);
  const asked = healthChecks;
  await new Promise((resolve) => setTimeout(resolve, 2_500));
  expect(healthChecks).toBe(asked);

  openCodeHealth = 'healthy';
  setNativeAppActive(true);
  await reached((state) => state.isConnected);
  setNativeAppActive(null);
});
