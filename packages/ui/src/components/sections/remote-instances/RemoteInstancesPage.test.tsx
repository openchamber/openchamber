import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { DesktopHost, HostProbeResult } from '@/lib/desktopHosts';
import type { Machine } from '@/lib/locations/nodes-api';

const dom = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: dom, document: dom.document, CustomEvent: dom.CustomEvent, navigator: dom.navigator, localStorage: dom.localStorage,
  Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
  Event: dom.Event, MouseEvent: dom.MouseEvent, MutationObserver: dom.MutationObserver,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
});

const sshState = {
  instances: [], statusesById: {}, importCandidates: [],
  load: async () => {}, loadImports: async () => {}, refreshStatuses: async () => {},
};
mock.module('@/stores/useDesktopSshStore', () => ({ useDesktopSshStore: (select: (state: unknown) => unknown) => select(sshState) }));
const uiState = { settingsRemoteInstancesSelectedId: null };
// useConfigStore subscribes to the UI store when it loads, through the Settings search index.
mock.module('@/stores/useUIStore', () => ({
  useUIStore: Object.assign((select: (state: unknown) => unknown) => select(uiState), { getState: () => uiState, subscribe: () => () => {} }),
}));
mock.module('@/hooks/useRuntimeAPIs', () => ({ useRuntimeAPIs: () => ({}) }));
mock.module('@/components/ui', () => ({ toast: { error() {}, warning() {} } }));

const desktop = await import('@/lib/desktop');
mock.module('@/lib/desktop', () => ({ ...desktop, isDesktopShell: () => true, isElectronShell: () => true }));
const baseHost: DesktopHost = {
  id: 'paired', label: 'Paired server', url: 'relay://server-1', clientToken: 'paired-token',
  requestHeaders: { 'X-Test': 'value' },
  relay: { serverId: 'server-1', relayUrl: 'wss://relay.example/ws', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x' } },
};
let host: DesktopHost;
let otherHosts: DesktopHost[];
let defaultHostId: string;
let saved: DesktopHost[];
let directStatus: HostProbeResult['status'];
let directOptions: unknown[];
let relayCalls: number;
const hosts = await import('@/lib/desktopHosts');
mock.module('@/lib/desktopHosts', () => ({
  ...hosts,
  desktopHostsGet: async () => ({ hosts: [host, ...otherHosts], defaultHostId }),
  desktopHostsSet: async (config: { hosts: DesktopHost[] }) => { saved = config.hosts; },
  desktopHostsPatch: async ({ upsert = [], remove = [], defaultHostId = 'local' }: { upsert?: DesktopHost[]; remove?: string[]; defaultHostId?: string | null }) => {
    saved = [host, ...otherHosts].filter((entry) => !remove.includes(entry.id)).map((entry) => upsert.find((changed) => changed.id === entry.id) ?? entry);
    otherHosts = saved.filter((entry) => entry.id !== host.id);
    return { hosts: saved, defaultHostId };
  },
  desktopHostProbe: async (_url: string, options: unknown) => {
    directOptions.push(options);
    return { status: directStatus, latencyMs: 1 };
  },
  probeRelayDesktopHost: async () => { relayCalls += 1; return { status: 'ok', latencyMs: 2 }; },
}));

const { I18nProvider } = await import('@/lib/i18n');
const { useEnterprisePolicyStore } = await import('@/stores/useEnterprisePolicyStore');
const { RemoteInstancesPage } = await import('./RemoteInstancesPage');
const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const { createRoot } = await import('react-dom/client');
let root: Root;
beforeEach(() => {
  useEnterprisePolicyStore.setState({ status: 'known', remoteMachines: true });
  host = { ...baseHost };
  otherHosts = [];
  defaultHostId = 'local';
  saved = [];
  directStatus = 'wrong-service';
  directOptions = [];
  relayCalls = 0;
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
const realFetch = globalThis.fetch;
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  globalThis.fetch = realFetch;
  Reflect.deleteProperty(window, '__OPENCHAMBER_LOCAL_ORIGIN__');
  switchRuntimeEndpoint({ apiBaseUrl: '' });
});

const render = async () => {
  await act(async () => root.render(<I18nProvider><RemoteInstancesPage /></I18nProvider>));
};
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')]
  .find((element) => element.textContent?.trim() === text)!;

for (const apiUrl of [undefined, 'http://192.0.2.10:3000/']) {
  test(`relay host rename preserves transport fields ${apiUrl ? 'after' : 'before'} learning a LAN address`, async () => {
    host = { ...host, ...(apiUrl ? { apiUrl } : {}) };
    await render();
    await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Actions for Paired server"]')!.click());
    await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === 'Edit connection')!.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    const inputs = dialog.querySelectorAll<HTMLInputElement>('input');
    expect(inputs).toHaveLength(1);
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(inputs[0], 'Renamed server');
      inputs[0]!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button('Save changes').click());
    expect(saved).toEqual([{ ...host, label: 'Renamed server' }]);
  });
}

test('saving a direct host with browser-window preference preserves its web URL', async () => {
  host = { id: 'direct', label: 'Direct server', url: 'https://server.example.test/saved/app', apiUrl: 'https://server.example.test/api-native', proxyBrowser: true };
  await render();
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Actions for Direct server"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === 'Edit connection')!.click());
  await act(async () => button('Save changes').click());
  expect(saved[0]).toMatchObject({
    url: 'https://server.example.test/saved/app',
    apiUrl: 'https://server.example.test/api-native',
    proxyBrowser: true,
  });
});

test('equivalent API URL spelling preserves a direct host web URL', async () => {
  host = {
    id: 'direct', label: 'Direct server', url: 'https://server.example.test/saved/app',
    apiUrl: 'https://server.example.test/api-native', proxyBrowser: true,
  };
  await render();
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Actions for Direct server"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === 'Edit connection')!.click());
  const urlInput = document.querySelector<HTMLInputElement>('[role="dialog"] input[placeholder="https://host:port"]');
  if (!urlInput) throw new Error('URL field was not found');
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(urlInput, 'https://server.example.test:443/api-native');
    urlInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => button('Save changes').click());
  expect(saved[0]).toMatchObject({
    url: 'https://server.example.test/saved/app',
    apiUrl: 'https://server.example.test/api-native',
    proxyBrowser: true,
  });
});

test('changing a direct host address updates both saved URLs', async () => {
  host = { id: 'direct', label: 'Direct server', url: 'https://server.example.test/saved/app', apiUrl: 'https://server.example.test/api-native' };
  await render();
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Actions for Direct server"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === 'Edit connection')!.click());
  const urlInput = document.querySelector<HTMLInputElement>('[role="dialog"] input[placeholder="https://host:port"]');
  if (!urlInput) throw new Error('URL field was not found');
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(urlInput, 'https://new.example.test/app');
    urlInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => button('Save changes').click());
  expect(saved[0]).toMatchObject({
    url: 'https://new.example.test/app',
    apiUrl: 'https://new.example.test/app',
  });
});

test('editing an HTTP direct host does not offer the browser-window preference', async () => {
  host = { id: 'direct', label: 'Direct server', url: 'http://192.0.2.20:3000' };
  await render();
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Actions for Direct server"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === 'Edit connection')!.click());
  expect(document.querySelector('[role="dialog"] [role="switch"]')).toBeNull();
});

test('changing an opted-in direct host to HTTP clears the browser-window preference', async () => {
  host = { id: 'direct', label: 'Direct server', url: 'https://server.example.test/app', proxyBrowser: true };
  await render();
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Actions for Direct server"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === 'Edit connection')!.click());
  const urlInput = document.querySelector<HTMLInputElement>('[role="dialog"] input[placeholder="https://host:port"]');
  if (!urlInput) throw new Error('URL field was not found');
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(urlInput, 'http://server.example.test/app');
    urlInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => button('Save changes').click());
  expect(saved[0]).toMatchObject({
    url: 'http://server.example.test/app',
    apiUrl: 'http://server.example.test/app',
  });
  expect(saved[0]?.proxyBrowser).toBeUndefined();
});

for (const status of ['wrong-service', 'incompatible'] as const) {
  test(`shows a connected host when direct is ${status} and relay answers`, async () => {
    host = { ...host, apiUrl: 'http://192.0.2.10:3000/' };
    directStatus = status;
    await render();
    expect(directOptions).toHaveLength(1);
    expect(directOptions[0]).toMatchObject({ expectedServerId: host.relay!.serverId, clientToken: host.clientToken });
    expect(relayCalls).toBe(1);
    expect(document.body.querySelector('[aria-label="Connected"]')).not.toBeNull();
    expect(document.body.textContent).not.toContain(status === 'wrong-service' ? 'Wrong service' : 'Incompatible');
  });
}

const machine = (id: string, name: string, serverId: string): Machine => ({
  id, linked: true, removal: null, name, serverId, source: 'pairing',
  routes: [{ kind: 'direct', label: '169.254.0.20:3000', url: 'http://169.254.0.20:3000' }], auto: true, addedAt: '', lastSeenAt: null, last: null,
  reach: 'online', route: 'direct', error: null, errorCode: null, slots: { total: 4, busy: 0, free: 4 }, projects: null, satellite: [], checkedAt: null,
});
const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]')];
const openMenu = async (name: string) => {
  await act(async () => document.querySelector<HTMLButtonElement>(`button[aria-label="Actions for ${name}"]`)!.click());
  return menuItems();
};

test("on this computer's server keeps a saved connection's menu open when its machine arrives", async () => {
  Object.assign(window, { __OPENCHAMBER_LOCAL_ORIGIN__: 'http://localhost' });
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => { arrive = resolve; });
  const answer = async (input: RequestInfo | URL) => {
    if (!String(input).endsWith('/api/openchamber/nodes')) return Response.json({}, { status: 404 });
    await arrived;
    return Response.json({ nodes: [machine('node-1', 'Workshop', 'server-2')] });
  };
  Object.assign(globalThis, { fetch: answer });
  directStatus = 'ok';
  host = { id: 'workshop', label: 'Workshop', url: 'http://192.0.2.20:3000/', nodeId: 'node-1', serverId: 'server-2' };

  await render();
  const texts = (await openMenu('Workshop')).map((item) => item.textContent);
  expect(texts).toContain('Edit connection');
  expect(texts).not.toContain('Rename');
  await act(async () => arrive());
  expect(menuItems().map((item) => item.textContent)).toContain('Rename');
});

test("on another computer's server lists each computer once, marks that server, and removes from one list at a time", async () => {
  let machines = [machine('there-1', 'Lab', 'server-3'), machine('there-2', 'Workshop', 'server-2')];
  const answer = async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input, 'http://localhost/');
    if (pathname.startsWith('/studio/api/openchamber/nodes/') && init?.method === 'DELETE') {
      machines = machines.filter(({ id }) => !pathname.endsWith(id));
      return Response.json({ removed: true, revoked: true });
    }
    if (pathname === '/studio/api/openchamber/nodes') return Response.json({ nodes: machines });
    return Response.json({}, { status: 404 });
  };
  Object.assign(globalThis, { fetch: answer });
  directStatus = 'ok';
  // Another server answers at the root of the paired one's address, and its id here is another machine's id there.
  host = { id: 'root', label: 'Root', url: 'http://192.0.2.10:3000/', nodeId: 'there-1', serverId: 'server-0' };
  otherHosts = [
    { id: 'paired', label: 'Studio', url: 'http://192.0.2.10:3000/studio/', nodeId: 'here-1', serverId: 'server-1' },
    // The same id in both lists, as after copying one computer's data to the other.
    { id: 'workshop', label: 'Workshop', url: 'http://192.0.2.20:3000/', nodeId: 'there-2', serverId: 'server-2' },
    { id: 'lab', label: 'Lab', url: 'http://192.0.2.30:3000/', nodeId: 'here-3', serverId: 'server-3' },
    { id: 'new', label: 'New box', url: 'http://192.0.2.40:3000/', nodeId: 'here-4' },
  ];
  switchRuntimeEndpoint({ apiBaseUrl: 'http://192.0.2.10:3000/studio', runtimeKey: 'host:paired' });
  const rows = () => [...document.querySelectorAll('[data-settings-item="machines.list"] .oc-tile:has(button[aria-label^="Actions for"])')]
    .map((row) => row.querySelector('[title]')!.textContent + ['Current', 'Default'].filter((mark) => row.textContent!.includes(mark)).map((mark) => ` · ${mark}`).join(''));
  const remove = async (items: HTMLElement[], action: string) => {
    await act(async () => items.find((item) => item.textContent === action)!.click());
    const question = document.querySelector('[role="dialog"]')!.textContent;
    await act(async () => document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]')!.click());
    return question;
  };
  const lists = () => ({ server: machines.map(({ name }) => name), saved: [host, ...otherHosts].map(({ label }) => label) });

  await render();
  expect(rows()).toEqual(['Lab', 'Workshop', 'Root', 'Studio · Current', 'New box']);

  const workshopItems = await openMenu('Workshop');
  const texts = workshopItems.map((item) => item.textContent);
  for (const action of ['Switch this window to it', 'Open in its own window', 'Open at start', 'Edit connection', 'Rename', 'Agents at once…', 'Remove connection', 'Remove from Studio']) {
    expect(texts).toContain(action);
  }
  expect(texts).not.toContain('Remove');
  expect(texts.join()).not.toContain("can't open");
  expect(await remove(workshopItems, 'Remove connection')).toContain("This desktop app forgets how to connect to it. Workshop stays in Studio's list.");
  expect(lists()).toEqual({ server: ['Lab', 'Workshop'], saved: ['Root', 'Studio', 'Lab', 'New box'] });
  expect(rows()).toEqual(['Lab', 'Workshop', 'Root', 'Studio · Current', 'New box']);

  // Meanwhile this computer learns which server the new connection reaches, and another window picks what opens at start; the next read of the machines picks both up.
  defaultHostId = 'paired';
  otherHosts = otherHosts.map((entry) => (entry.id === 'new' ? { ...entry, serverId: 'server-2' } : entry));
  expect(await remove(await openMenu('Lab'), 'Remove from Studio')).toContain('Remove Lab from Studio?');
  expect(lists()).toEqual({ server: ['Workshop'], saved: ['Root', 'Studio', 'Lab', 'New box'] });
  expect(rows()).toEqual(['Workshop', 'Root', 'Studio · Current · Default', 'Lab']);

  await remove(await openMenu('Lab'), 'Remove');
  expect(lists()).toEqual({ server: ['Workshop'], saved: ['Root', 'Studio', 'New box'] });

  await remove(await openMenu('Studio'), 'Remove');
  expect(rows()).toEqual(['Workshop', 'Root']);
  expect((await openMenu('Workshop')).at(-1)!.textContent).toBe('Remove from http://192.0.2.10:3000/studio');
});
