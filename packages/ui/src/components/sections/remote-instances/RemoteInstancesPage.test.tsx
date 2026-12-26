import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { DesktopHost, HostProbeResult } from '@/lib/desktopHosts';
import { SSH_CONNECT_CANCELLED_ERROR, type DesktopSshInstance, type DesktopSshInstanceStatus } from '@/lib/desktopSsh';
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

const failures: [string, string | undefined][] = [];
let sshFailure = '';
const failSsh = async () => { throw new Error(sshFailure); };
interface SshMachines { instances: DesktopSshInstance[]; statusesById: Record<string, DesktopSshInstanceStatus> }
const noSsh: SshMachines = { instances: [], statusesById: {} };
const sshState = {
  ...noSsh, importCandidates: [], connect: failSsh, disconnect: failSsh,
  load: async () => {}, loadImports: async () => {}, refreshStatuses: async () => {},
  // The desktop shell drops the saved host together with its SSH instance.
  removeInstance: async (id: string): Promise<void> => {
    sshState.instances = sshState.instances.filter((instance) => instance.id !== id);
    otherHosts = otherHosts.filter((entry) => entry.id !== id);
  },
};
mock.module('@/stores/useDesktopSshStore', () => ({ useDesktopSshStore: (select: (state: unknown) => unknown) => select(sshState) }));
const uiState: { settingsRemoteInstancesSelectedId: string | null; setSettingsRemoteInstancesSelectedId: (id: string | null) => void } = {
  settingsRemoteInstancesSelectedId: null,
  setSettingsRemoteInstancesSelectedId: (id) => { uiState.settingsRemoteInstancesSelectedId = id; },
};
// useConfigStore subscribes to the UI store when it loads, through the Settings search index.
mock.module('@/stores/useUIStore', () => ({
  useUIStore: Object.assign((select: (state: unknown) => unknown) => select(uiState), { getState: () => uiState, subscribe: () => () => {} }),
}));
mock.module('@/hooks/useRuntimeAPIs', () => ({ useRuntimeAPIs: () => ({}) }));
mock.module('@/components/ui', () => ({ toast: { error(title: string, options?: { description?: string }) { failures.push([title, options?.description]); }, warning() {}, success() {} } }));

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
let readFailure = '';
let directStatus: HostProbeResult['status'];
let directOptions: unknown[];
let relayCalls: number;
// What the desktop shell stores, shared by every window.
Object.assign(window, { __OPENCHAMBER_DESKTOP__: { invoke: async (command: string, args: { input: { hosts: DesktopHost[]; defaultHostId: string } }) => {
  if (command === 'desktop_hosts_get' && readFailure) throw new Error(readFailure);
  if (command === 'desktop_hosts_get') return { hosts: [host, ...otherHosts], defaultHostId };
  if (command === 'desktop_ssh_instances_get') return { instances: sshState.instances };
  if (command !== 'desktop_hosts_set') return null;
  saved = args.input.hosts;
  otherHosts = saved.filter((entry) => entry.id !== host.id);
  defaultHostId = args.input.defaultHostId;
  return null;
} } });
const hosts = await import('@/lib/desktopHosts');
mock.module('@/lib/desktopHosts', () => ({
  ...hosts,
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
  readFailure = '';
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
  Object.assign(sshState, noSsh);
  uiState.settingsRemoteInstancesSelectedId = null;
  failures.length = 0;
});

const render = async () => {
  await act(async () => root.render(<I18nProvider><RemoteInstancesPage /></I18nProvider>));
};
const flushMicrotasks = async () => {
  for (let step = 0; step < 20; step += 1) await Promise.resolve();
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
  routes: [{ kind: 'direct', label: '169.254.0.20:3000', url: 'http://169.254.0.20:3000' }], auto: true, agents: true, addedAt: '', lastSeenAt: null, last: null,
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

for (const currentId of ['lan', 'vpn']) {
  test(`marks the current address on a machine with LAN and VPN connections (${currentId})`, async () => {
    const lan = 'http://192.0.2.20:3000/';
    const vpn = 'http://198.51.100.20:3000/';
    host = { id: 'lan', label: 'Workshop', url: lan, nodeId: 'node-1', serverId: 'server-1' };
    otherHosts = [{ ...host, id: 'vpn', url: vpn }];
    defaultHostId = 'lan';
    directStatus = 'ok';
    Object.assign(globalThis, {
      fetch: async (input: RequestInfo | URL) => {
        const { pathname } = new URL(input instanceof Request ? input.url : input, 'http://localhost/');
        if (pathname === '/api/fs/home') return Response.json({ home: '/home/test' });
        return pathname === '/api/openchamber/nodes'
          ? Response.json({ nodes: [machine('node-1', 'Workshop', 'server-1')] })
          : Response.json({}, { status: 404 });
      },
    });
    switchRuntimeEndpoint({ apiBaseUrl: currentId === 'lan' ? lan : vpn, runtimeKey: `host:${currentId}` });

    await render();
    const switchActions = (await openMenu('Workshop')).filter((item) => item.textContent === 'Switch this window to it');

    const labels = [...document.querySelectorAll('[data-slot="dropdown-menu-label"]')];
    expect(switchActions.map((action) => document.getElementById(action.getAttribute('aria-describedby') ?? ''))).toEqual(labels);
    const currentAddress = currentId === 'lan' ? lan : vpn;
    const otherAddress = currentId === 'lan' ? vpn : lan;
    expect(labels.find((label) => label.textContent?.startsWith(currentAddress))?.textContent).toContain('Current');
    expect(labels.find((label) => label.textContent?.startsWith(otherAddress))?.textContent).toBe(otherAddress);
  });
}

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
    .map((row) => row.querySelector('span[title]')!.textContent + ['Current', 'Default'].filter((mark) => row.textContent!.includes(mark)).map((mark) => ` · ${mark}`).join(''));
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

const askToRemove = async (editDialog: Element) => {
  await act(async () => [...editDialog.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === 'Remove')!.click());
  const confirmDialog = [...document.querySelectorAll('[role="dialog"]')].find((dialog) => dialog.textContent?.includes('Remove this connection?'));
  if (!confirmDialog) throw new Error('Missing remove confirmation');
  return confirmDialog;
};
const LAST_CONNECTION = 'This is the last way this computer connects to the server. Removing it also unlinks the server from this computer.';
const OTHERS_STAY = 'Other connections to the same server stay.';

const openAddressEditor = async () => {
  await openMenu('Workshop');
  const label = [...document.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-label"]')]
    .find((item) => item.textContent?.trim() === 'https://demo-server.example/');
  if (!label) throw new Error('Missing address connection label');
  let candidate = label.nextElementSibling;
  let edit: HTMLElement | null = null;
  while (candidate && candidate.getAttribute('data-slot') !== 'dropdown-menu-label') {
    if (candidate instanceof HTMLElement && candidate.getAttribute('role') === 'menuitem' && candidate.textContent?.trim() === 'Edit connection') {
      edit = candidate;
      break;
    }
    candidate = candidate.nextElementSibling;
  }
  if (!edit) throw new Error('Missing edit action for the address connection');
  await act(async () => edit.click());
  const dialog = document.querySelector('[role="dialog"]');
  const addressInput = [...(dialog?.querySelectorAll<HTMLInputElement>('input') ?? [])]
    .find((input) => input.value === 'https://demo-server.example/');
  if (!addressInput) throw new Error('Expected the address connection edit form');
  return dialog!;
};

for (const scenario of [
  { name: 'default', initialDefault: 'address-1', pickedMeanwhile: null, expectedDefault: 'local', keepsDefault: false },
  { name: 'non-default', initialDefault: 'ssh-1', pickedMeanwhile: null, expectedDefault: 'ssh-1', keepsDefault: true },
  { name: 'formerly default', initialDefault: 'address-1', pickedMeanwhile: 'ssh-1', expectedDefault: 'ssh-1', keepsDefault: true },
] as const) {
  test(`removes only the ${scenario.name} address connection when the same machine also has an SSH connection`, async () => {
    const machineNode = machine('node-1', 'Workshop', 'server-1');
    Object.assign(globalThis, {
      fetch: async (input: RequestInfo | URL) => {
        const path = new URL(input instanceof Request ? input.url : input, 'http://localhost/').pathname;
        if (path === '/api/openchamber/nodes') return Response.json({ nodes: [machineNode] });
        return Response.json({}, { status: 404 });
      },
    });
    directStatus = 'ok';
    host = { id: 'ssh-1', label: 'Workshop', url: 'http://localhost:4321', nodeId: 'node-1', serverId: 'server-1' };
    otherHosts = [{ id: 'address-1', label: 'Workshop', url: 'https://demo-server.example/', nodeId: 'node-1', serverId: 'server-1' }];
    defaultHostId = scenario.initialDefault;
    sshState.instances = [{
      id: 'ssh-1', sshCommand: 'ssh demo@demo-server.example', connectionTimeoutSec: 60,
      remoteOpenchamber: { mode: 'managed', keepRunning: true, bindHost: '127.0.0.1', installMethod: 'auto', uploadBundleOverSsh: false },
      localForward: { bindHost: '127.0.0.1' }, auth: {}, portForwards: [],
    }];
    sshState.statusesById = { 'ssh-1': { id: 'ssh-1', phase: 'ready', startedByUs: false, retryAttempt: 0, requiresUserAction: false, updatedAtMs: 0 } };

    await render();
    expect(document.body.textContent).toContain('Default');
    const editDialog = await openAddressEditor();
    const confirmDialog = await askToRemove(editDialog);
    expect(confirmDialog.textContent).toContain(OTHERS_STAY);
    expect(confirmDialog.textContent).not.toContain(LAST_CONNECTION);
    // Another window picks what opens at start while the question is on screen.
    if (scenario.pickedMeanwhile) defaultHostId = scenario.pickedMeanwhile;
    const confirmButton = [...(confirmDialog.querySelectorAll('button'))].find((button) => button.textContent?.trim() === 'Remove');
    if (!confirmButton) throw new Error('Missing remove confirmation button');
    await act(async () => {
      confirmButton.click();
      await flushMicrotasks();
    });

    expect(defaultHostId).toBe(scenario.expectedDefault);
    expect(saved.map((entry) => entry.id)).toEqual(['ssh-1']);
    expect(sshState.instances.map((instance) => instance.id)).toEqual(['ssh-1']);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect((document.body.textContent ?? '').includes('Default')).toBe(scenario.keepsDefault);
    const remainingItems = (await openMenu('Workshop')).map((item) => item.textContent);
    expect(remainingItems).toContain('Disconnect');
    expect(remainingItems.filter((text) => text === 'Edit connection')).toHaveLength(1);
    expect(remainingItems.join()).not.toContain('https://demo-server.example/');
  });
}

for (const url of ['http://192.0.2.10:3000/', 'relay://server-1']) {
  test(`says that removing ${url}, the last connection to a machine, also unlinks it`, async () => {
    host = { ...host, url, nodeId: 'node-1', serverId: 'server-1' };
    otherHosts = [{ id: 'other', label: 'Other machine', url: 'http://192.0.2.20:3000/', nodeId: 'node-2', serverId: 'server-2' }];
    await render();
    await act(async () => (await openMenu('Paired server')).find((item) => item.textContent === 'Edit connection')!.click());
    const confirmDialog = await askToRemove(document.querySelector('[role="dialog"]')!);
    expect(confirmDialog.textContent).toContain(LAST_CONNECTION);
    expect(confirmDialog.textContent).not.toContain(OTHERS_STAY);
    await act(async () => {
      [...confirmDialog.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === 'Remove')!.click();
      await flushMicrotasks();
    });
    expect(saved.map((entry) => entry.id)).toEqual(['other']);
  });
}

for (const choice of ['Remove', 'Cancel'] as const) {
  test(`asks again when another window leaves only this connection during the question, then ${choice}`, async () => {
    host = { ...host, url: 'http://192.0.2.10:3000/', nodeId: 'node-1', serverId: 'server-1' };
    otherHosts = [{ id: 'second', label: 'Paired server', url: 'http://192.0.2.11:3000/', nodeId: 'node-1', serverId: 'server-1' }];
    await render();
    await act(async () => (await openMenu('Paired server')).find((item) => item.textContent === 'Edit connection')!.click());
    const press = async (dialog: Element, text: string) => act(async () => {
      [...dialog.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === text)!.click();
      await flushMicrotasks();
    });
    const first = await askToRemove(document.querySelector('[role="dialog"]')!);
    expect(first.textContent).toContain(OTHERS_STAY);
    otherHosts = [];
    saved = [host];
    await press(first, 'Remove');
    expect(saved).toEqual([host]);
    const second = [...document.querySelectorAll('[role="dialog"]')].find((dialog) => dialog.textContent?.includes(LAST_CONNECTION));
    if (!second) throw new Error('Missing the last connection warning');
    await press(second, choice);
    expect(saved).toEqual(choice === 'Remove' ? [] : [host]);
  });
}

const sshInstance: DesktopSshInstance = {
  id: 'ssh-1', sshCommand: 'ssh box', connectionTimeoutSec: 60,
  remoteOpenchamber: { mode: 'managed', keepRunning: true, bindHost: '127.0.0.1', installMethod: 'auto', uploadBundleOverSsh: false },
  localForward: { bindHost: '127.0.0.1' }, auth: {}, portForwards: [],
};
const LAN = 'http://192.0.2.20:3000/';
const VPN = 'http://198.51.100.20:3000/';
const ALREADY_SAVED = 'This address is already saved.';
const type = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const addressField = () => document.querySelector<HTMLInputElement>('[role="dialog"] input[placeholder^="https:"]')!;
const submitDialog = async (action: string) => act(async () => {
  button(action).click();
  await flushMicrotasks();
});
const addAddress = async (address: string) => {
  await act(async () => button('Add machine').click());
  await act(async () => button('Address').click());
  await type(addressField(), address);
  await submitDialog('Add server');
};
const alertText = () => document.querySelector('[role="alert"]')?.textContent;

for (const address of [VPN, 'http://198.51.100.20:3000', 'HTTP://198.51.100.20:3000//#top']) {
  test(`says that ${address} is already saved instead of adding it again`, async () => {
    host = { id: 'lan', label: 'Workshop', url: LAN };
    otherHosts = [{ id: 'vpn', label: 'Workshop', url: VPN, apiUrl: VPN }];
    await render();
    await addAddress(address);

    expect(saved).toEqual([]);
    expect(alertText()).toBe(ALREADY_SAVED);
    expect(addressField().value).toBe(address);

    await type(addressField(), 'http://198.51.100.21:3000');
    expect(alertText()).toBeUndefined();
    await submitDialog('Add server');
    expect(saved.map((entry) => entry.url)).toEqual(['http://198.51.100.21:3000', LAN, VPN]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
}

for (const address of ['http://198.51.100.20:3001', 'https://198.51.100.20:3000', 'http://198.51.100.20:3000/studio']) {
  test(`adds ${address} next to ${VPN}`, async () => {
    host = { id: 'vpn', label: 'Workshop', url: VPN };
    await render();
    await addAddress(address);
    expect(saved.map((entry) => entry.url)).toEqual([address, VPN]);
  });
}

for (const [kind, taken] of [
  ['an SSH tunnel', { id: 'ssh-1', label: 'SSH box', url: VPN }],
  ['a relay connection that learned it', { ...baseHost, apiUrl: VPN }],
] satisfies [string, DesktopHost][]) {
  test(`adds an address that only ${kind} uses`, async () => {
    host = taken;
    if (host.id === 'ssh-1') sshState.instances = [sshInstance];
    await render();
    await addAddress(VPN);
    expect(saved.map((entry) => entry.url)).toEqual([VPN, taken.url]);
  });
}

test('a one-time link to a saved address keeps the connection and opens the link', async () => {
  const link = 'http://localhost/connect?t=one-time';
  host = { id: 'tunnel', label: 'Workshop', url: 'http://localhost', apiUrl: 'http://localhost', clientToken: 'kept' };
  await render();
  await addAddress(link);
  expect(saved).toEqual([host]);
  expect(window.location.href).toBe(link);
});

const savedElsewhere: DesktopHost = { id: 'elsewhere', label: 'Office', url: 'http://localhost/', apiUrl: 'http://localhost/', clientToken: 'kept' };
const editConnection = async (name: string) => act(async () => (await openMenu(name)).find((item) => item.textContent === 'Edit connection')!.click());

for (const [action, save] of [['adding', 'Add server'], ['editing to', 'Save changes']]) {
  test(`${action} an address that another window has just saved is refused`, async () => {
    host = { id: 'lan', label: 'Workshop', url: LAN };
    await render();
    if (action === 'adding') {
      await act(async () => button('Add machine').click());
      await act(async () => button('Address').click());
    } else await editConnection('Workshop');
    await type(addressField(), savedElsewhere.url);
    otherHosts = [savedElsewhere];
    await submitDialog(save!);
    expect(saved).toEqual([]);
    expect(alertText()).toBe(ALREADY_SAVED);
  });
}

test('a one-time link to an address that another window has just saved keeps that connection', async () => {
  const link = 'http://localhost/connect?t=second';
  host = { id: 'lan', label: 'Workshop', url: LAN };
  await render();
  otherHosts = [savedElsewhere];
  await addAddress(link);
  expect(saved).toEqual([host, savedElsewhere]);
  expect(window.location.href).toBe(link);
});

test('says why an address could not be checked and saves nothing', async () => {
  host = { id: 'lan', label: 'Workshop', url: LAN };
  await render();
  readFailure = 'The saved list could not be read';
  await addAddress(VPN);
  expect(saved).toEqual([]);
  expect(alertText()).toBe(readFailure);
});

test('forgets that an address is already saved when the dialog closes', async () => {
  host = { id: 'vpn', label: 'Workshop', url: VPN };
  await render();
  await addAddress(VPN);
  expect(alertText()).toBe(ALREADY_SAVED);
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent === 'Cancel' && !entry.disabled)!.click());
  expect(alertText()).toBeUndefined();
});

test('editing refuses the address of another connection and still saves the rest', async () => {
  host = { id: 'lan', label: 'Workshop', url: LAN };
  otherHosts = [{ id: 'vpn', label: 'Office', url: VPN }, { id: 'copy', label: 'Office copy', url: VPN }];
  await render();
  await editConnection('Workshop');
  await type(addressField(), VPN);
  await submitDialog('Save changes');
  expect(saved).toEqual([]);
  expect(alertText()).toBe(ALREADY_SAVED);
  await type(addressField(), LAN);
  expect(alertText()).toBeUndefined();
  await submitDialog('Cancel');

  await editConnection('Office copy');
  await type(document.querySelector<HTMLInputElement>('[role="dialog"] input')!, 'Renamed');
  await submitDialog('Save changes');
  expect(saved.map(({ label, url }) => [label, url])).toEqual([['Workshop', LAN], ['Office', VPN], ['Renamed', VPN]]);
});

test('removing an SSH machine from its editor also drops its row from the list', async () => {
  otherHosts = [{ id: 'ssh-1', label: 'SSH box', url: 'http://localhost:4321' }];
  sshState.instances = [{
    id: 'ssh-1', sshCommand: 'ssh box', connectionTimeoutSec: 60,
    remoteOpenchamber: { mode: 'managed', keepRunning: true, bindHost: '127.0.0.1', installMethod: 'auto', uploadBundleOverSsh: false },
    localForward: { bindHost: '127.0.0.1' }, auth: {}, portForwards: [],
  }];
  uiState.settingsRemoteInstancesSelectedId = 'ssh-1';
  await render();
  await act(async () => {
    button('Remove').click();
    await flushMicrotasks();
  });
  await act(async () => {
    const question = [...document.querySelectorAll('[role="dialog"]')].at(-1)!;
    [...question.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === 'Remove')!.click();
    await flushMicrotasks();
  });
  await render();

  expect(failures).toEqual([]);
  expect(document.querySelector('button[aria-label="Actions for Paired server"]')).not.toBeNull();
  expect(document.querySelector('button[aria-label="Actions for SSH box"]')).toBeNull();
});

test('port forward labels and hints speak the interface language', async () => {
  const { useI18nStore } = await import('@/lib/i18n/store');
  await useI18nStore.getState().setLocale('uk');
  try {
    otherHosts = [{ id: 'ssh-1', label: 'SSH box', url: 'http://localhost:4321' }];
    sshState.instances = [{
      id: 'ssh-1', sshCommand: 'ssh box', connectionTimeoutSec: 60,
      remoteOpenchamber: { mode: 'managed', keepRunning: true, bindHost: '127.0.0.1', installMethod: 'auto', uploadBundleOverSsh: false },
      localForward: { bindHost: '127.0.0.1' }, auth: {},
      portForwards: [
        { id: 'local', enabled: true, type: 'local', localPort: 8080, remoteHost: 'db', remotePort: 5432 },
        { id: 'remote', enabled: true, type: 'remote', localPort: 3000, remoteHost: 'db', remotePort: 9000 },
      ],
    }];
    uiState.settingsRemoteInstancesSelectedId = 'ssh-1';
    await render();
    for (const text of ['Додаткові налаштування', '8080', '3000']) {
      const trigger = [...document.querySelectorAll('button')].find((entry) => entry.textContent?.includes(text));
      if (!trigger) throw new Error(`Missing control: ${text}`);
      await act(async () => { trigger.click(); await flushMicrotasks(); });
    }
    const page = document.body.textContent ?? '';
    for (const label of ['Локальне прослуховування', 'Віддалена ціль', 'Локальна ціль', 'Віддалене прослуховування']) expect(page).toContain(label);
    for (const label of ['Local listen', 'Remote target', 'Local target', 'Remote listen']) expect(page).not.toContain(label);
  } finally {
    await useI18nStore.getState().setLocale('en');
  }
});

const sshOutcomes: { phase: DesktopSshInstanceStatus['phase']; action: string; failure: string; reported: typeof failures }[] = [
  { phase: 'idle', action: 'Connect', failure: SSH_CONNECT_CANCELLED_ERROR, reported: [] },
  { phase: 'idle', action: 'Connect', failure: 'Host key verification failed', reported: [['Failed to connect the machine', 'Host key verification failed']] },
  { phase: 'ready', action: 'Disconnect', failure: 'ssh did not exit', reported: [['Failed to disconnect the machine', 'ssh did not exit']] },
];
for (const { phase, action, failure, reported } of sshOutcomes) {
  test(`${action} on an SSH machine that ends with "${failure}" ${reported.length ? 'reports the failure' : 'reports nothing'}`, async () => {
    host = { id: 'ssh-1', label: 'SSH box', url: 'http://localhost:4321' };
    sshState.instances = [sshInstance];
    sshState.statusesById = { 'ssh-1': { id: 'ssh-1', phase, startedByUs: false, retryAttempt: 0, requiresUserAction: false, updatedAtMs: 0 } };
    sshFailure = failure;
    await render();
    const items = await openMenu('SSH box');
    await act(async () => items.find((item) => item.textContent === action)!.click());

    expect(failures).toEqual(reported);
  });
}

test('a pairing link saves the server that issued the token, and refuses one the link does not name', async () => {
  const url = 'http://192.0.2.10:3000';
  host = { id: 'box', label: 'Box', url, clientToken: 'refused', serverId: 'issuer' };
  Object.assign(globalThis, {
    fetch: async (input: RequestInfo | URL) => {
      const { pathname } = new URL(input instanceof Request ? input.url : input, 'http://localhost/');
      if (pathname === '/api/client-auth/pairing/redeem') return Response.json({ clientToken: 'issued-token', serverId: 'issuer' });
      return pathname === '/health' ? Response.json({ serverId: 'next' }) : Response.json({}, { status: 404 });
    },
  });
  const pair = async (serverId?: string) => {
    const payload = { v: 2, pairingId: 'pair_1', secret: 'secret_1', label: 'Box', serverId, candidates: [{ type: 'lan', url }] };
    const input = document.querySelector<HTMLInputElement>('input[placeholder^="openchamber://connect"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(input, `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input.closest('form')!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  };
  await render();
  await act(async () => document.querySelector<HTMLButtonElement>('button[data-settings-item="machines.add"]')!.click());

  await pair('b'.repeat(43));
  expect(document.querySelector('#direct-import-error')?.textContent).toContain('A different OpenChamber answered at this address.');
  expect(saved).toEqual([]);

  await pair();
  expect(saved).toMatchObject([{ id: 'box', clientToken: 'issued-token', serverId: 'issuer' }]);
});

for (const [answering, token, expected] of [['new-server', 'new-token', 'new-server'], [undefined, 'new-token', 'old-server'], ['new-server', 'saved-token', 'old-server']] as const) {
  test(`editing a machine with ${token} while ${answering ?? 'nobody'} answers keeps it on ${expected}`, async () => {
    host = { id: 'box', label: 'Box', url: 'http://192.0.2.10:3000/', clientToken: 'saved-token', serverId: 'old-server' };
    Object.assign(globalThis, {
      fetch: async (input: RequestInfo | URL) => {
        const { pathname } = new URL(input instanceof Request ? input.url : input, 'http://localhost/');
        return pathname === '/health' && answering ? Response.json({ serverId: answering }) : Response.json({}, { status: 404 });
      },
    });
    await render();
    await act(async () => (await openMenu('Box')).find((item) => item.textContent === 'Edit connection')!.click());
    const input = [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input')].find(({ value }) => value === 'saved-token')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(input, token);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      button('Save changes').click();
      await flushMicrotasks();
    });
    expect(saved).toMatchObject([{ id: 'box', clientToken: token, serverId: expected }]);
  });
}
