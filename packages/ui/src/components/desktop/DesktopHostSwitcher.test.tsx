import { afterAll, afterEach, expect, mock, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { DesktopHost, HostProbeResult } from '@/lib/desktopHosts';
import { serveTestHttp } from '@/lib/test-http-server';

const dom = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: dom, document: dom.document, navigator: dom.navigator,
  Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
  Event: dom.Event, CustomEvent: dom.CustomEvent, MouseEvent: dom.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: dom.localStorage,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom),
});

let settingsOpen = false;
mock.module('@/stores/useUIStore', () => ({
  useUIStore: (select: (state: unknown) => unknown) => select({ setSettingsDialogOpen(open: boolean) { settingsOpen = open; }, setSettingsPage() {} }),
}));
mock.module('@/stores/useConfigStore', () => ({
  useConfigStore: (select: (state: unknown) => unknown) => select({ isConnected: true }),
}));
mock.module('@/components/ui', () => ({ toast: { error() {} } }));

const host: DesktopHost = {
  id: 'paired', label: 'Paired server', url: 'relay://server-1',
  apiUrl: 'http://192.0.2.10:3000', clientToken: 'paired-token',
  relay: { serverId: 'server-1', relayUrl: 'wss://relay.example/ws', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x' } },
};
const plainHost: DesktopHost = { id: 'plain', label: 'Plain server', url: 'http://192.0.2.20:3000', apiUrl: 'http://192.0.2.20:3000' };
const extraHosts: DesktopHost[] = [];
let plainStatus: HostProbeResult['status'] = 'unreachable';
let releaseBackground!: () => void;
const background = new Promise<void>((resolve) => { releaseBackground = resolve; });
const directOptions: unknown[] = [];
let directCalls = 0;
type RuntimeTarget = Parameters<typeof import('@/lib/runtime-switch').switchRuntimeEndpoint>[0];
const switches: RuntimeTarget[] = [];
let relayCalls = 0;

const desktop = await import('@/lib/desktop');
mock.module('@/lib/desktop', () => ({ ...desktop, isDesktopShell: () => true, isElectronShell: () => true }));
let recordOpen!: (savedHost: DesktopHost | undefined) => void;
const opened = new Promise<DesktopHost | undefined>((resolve) => { recordOpen = resolve; });
const hosts = await import('@/lib/desktopHosts');
const choice = { id: 'node-42', name: 'Hub only', serverId: 'srv-42', addresses: [] };
let attached: DesktopHost | undefined;
let requestAccess: () => Promise<DesktopHost | undefined> = async () => undefined;
mock.module('@/lib/desktopHosts', () => ({
  ...hosts,
  desktopOpenNewWindowForHost: async (id: string) => { recordOpen([host, plainHost, attached].find((entry) => entry?.id === id)); },
  desktopHostsGet: async () => ({ hosts: [host, plainHost, ...(attached ? [attached] : []), ...extraHosts], unpairedWindows: attached ? [] : [choice], defaultHostId: 'local', localOrigin: 'http://localhost' }),
  tryOpenDesktopHost: () => requestAccess(),
  attachDesktopWindow: async (target: typeof choice, entry: DesktopHost) => {
    attached = { ...entry, nodeId: target.id, serverId: target.serverId, label: target.name };
    return attached;
  },
  desktopLocalClientTokenGet: async () => 'local-token',
  serverIdAt: async () => choice.serverId,
  desktopHostProbe: async (url: string, options: unknown): Promise<HostProbeResult> => {
    if (url === plainHost.apiUrl) return { status: plainStatus, latencyMs: 1 };
    if (url !== host.apiUrl) return { status: 'ok', latencyMs: 1 };
    directOptions.push(options);
    if (++directCalls === 1) await background;
    return { status: 'wrong-service', latencyMs: 1 };
  },
  probeRelayDesktopHost: async () => { relayCalls += 1; return { status: 'ok', latencyMs: 2 }; },
}));
const ssh = await import('@/lib/desktopSsh');
mock.module('@/lib/desktopSsh', () => ({ ...ssh, desktopSshInstancesGet: async () => ({ instances: [] }), desktopSshStatus: async () => [] }));
const runtime = await import('@/lib/runtime-switch');
const openRuntime = runtime.switchRuntimeEndpoint;
mock.module('@/lib/runtime-switch', () => ({
  ...runtime, switchRuntimeEndpoint: (config: RuntimeTarget) => { switches.push(config); },
}));
mock.module('@/lib/desktopRelayRestore', () => ({ scheduleDesktopHostCandidateRefresh: () => undefined }));

const { runtimeFetch } = await import('@/lib/runtime-fetch');
const { I18nProvider } = await import('@/lib/i18n');
const { DesktopHostSwitcherDialog } = await import('./DesktopHostSwitcher');
const { OverlayContainerContext } = await import('@/components/ui/overlay-container');
const { useSettingsOverlayContainer } = await import('@/components/views/settingsOverlayContainer');
const { isDesktopHostStatusPending } = await import('@/lib/desktopHostStatus');
afterEach(() => {
  releaseBackground();
});
afterAll(async () => {
  await dom.happyDOM.close();
});

test('selecting a learned relay host during its background probe checks identity and falls back to relay', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const mounted = createRoot(container);
  try {
    await act(async () => {
      mounted.render(<I18nProvider><DesktopHostSwitcherDialog open embedded onOpenChange={() => undefined} /></I18nProvider>);
    });
    expect(isDesktopHostStatusPending(host.id)).toBe(true);
    const active = container.querySelector('button[aria-current="true"]');
    expect(active?.getAttribute('aria-label')).toBe('Switch to Local');
    expect([...active?.querySelectorAll('use') ?? []].map((icon) => icon.getAttribute('href'))).toEqual(['#oc-machine', '#oc-check']);
    expect(active?.textContent).toContain('1 ms');
    expect(active?.textContent).not.toContain('Connected');
    expect(active?.getAttribute('aria-description')).toContain('Connected');
    expect(container.querySelector('button[aria-label="Switch to Plain server"]')?.textContent).toContain('Unreachable');
    const row = [...container.querySelectorAll<HTMLElement>('[role="button"], button')]
      .find((element) => element.textContent?.includes(host.label));
    expect(row).toBeDefined();
    await act(async () => row!.click());
    expect(directCalls).toBe(2);
    expect(directOptions[1]).toMatchObject({ expectedServerId: host.relay!.serverId, clientToken: host.clientToken });
    expect(relayCalls).toBe(1);
    expect(switches).toHaveLength(1);
    expect(switches[0]?.relay).toEqual(host.relay);
  } finally {
    await act(async () => mounted.unmount());
  }
});

test('a failed switch check keeps its dialog open, and Retry switches once the host answers again', async () => {
  // Issue 7710: the instance was restarting. The check used to end in a one-shot toast.
  const container = document.createElement('div');
  document.body.append(container);
  const mounted = createRoot(container);
  const button = (label: string) => [...document.body.querySelectorAll<HTMLElement>('button')]
    .find((element) => element.textContent?.includes(label) || element.getAttribute('aria-label')?.includes(label));
  try {
    plainStatus = 'unreachable';
    await act(async () => {
      mounted.render(<I18nProvider><DesktopHostSwitcherDialog open embedded onOpenChange={() => undefined} /></I18nProvider>);
    });
    await act(async () => button('Switch to Plain server')!.click());

    expect(document.body.textContent).toContain('Machine "Plain server" is unreachable');
    expect(button('Retry')).toBeDefined();
    expect(switches.some((entry) => entry.apiBaseUrl === plainHost.apiUrl)).toBe(false);

    plainStatus = 'ok';
    await act(async () => button('Retry')!.click());

    expect(switches.some((entry) => entry.apiBaseUrl === plainHost.apiUrl)).toBe(true);
    expect(button('Retry')).toBeUndefined();
  } finally {
    await act(async () => mounted.unmount());
  }
});

test('a hub-only machine can cancel sign-in, ignore a late answer and switch with a new desktop credential', async () => {
  const container = document.body.appendChild(document.createElement('div'));
  const mounted = createRoot(container);
  const row = () => container.querySelector<HTMLButtonElement>('button[aria-label="Switch to Hub only"]')!;
  const cancel = () => [...container.querySelectorAll('button')].find((entry) => entry.textContent === 'Cancel')!;
  const before = switches.length;
  const entry = { id: 'window-42', label: 'Server', url: 'http://192.0.2.42:3000', clientToken: 'desktop-token' };
  try {
    await act(async () => mounted.render(<I18nProvider><DesktopHostSwitcherDialog open embedded onOpenChange={() => undefined} /></I18nProvider>));
    expect(row().textContent).toContain('Auth required');
    await act(async () => row().click());
    expect(container.textContent).toContain('On Hub only');
    await act(async () => cancel().click());
    let finish!: (value: DesktopHost) => void;
    requestAccess = () => new Promise((resolve) => { finish = resolve; });
    await act(async () => row().click());
    await act(async () => cancel().click());
    await act(async () => finish(entry));
    expect(attached).toBeUndefined();
    expect(switches).toHaveLength(before);
    requestAccess = async () => entry;
    await act(async () => row().click());
    expect(attached).toMatchObject({ nodeId: choice.id, serverId: choice.serverId, label: choice.name });
    expect(switches.at(-1)).toMatchObject({ apiBaseUrl: entry.url, clientToken: entry.clientToken });
    expect(container.querySelectorAll('button[aria-label="Switch to Hub only"]')).toHaveLength(1);
    expect(row().textContent).not.toContain('Auth required');
  } finally {
    await act(async () => mounted.unmount());
    attached = undefined;
    requestAccess = async () => undefined;
  }
});

test('two windows signing in to the same machine reuse the first desktop credential', async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'locks');
  const queues = new Map<string, Promise<void>>();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: {
    request(name: string, run: () => Promise<void>) {
      const next = (queues.get(name) ?? Promise.resolve()).then(run);
      queues.set(name, next);
      return next;
    },
  } });
  let issued = 0;
  requestAccess = async () => ({ id: 'saved', label: choice.name, url: 'http://192.0.2.42:3000', clientToken: `token-${++issued}` });
  const container = document.body.appendChild(document.createElement('div'));
  const mounted = createRoot(container);
  const before = switches.length;
  try {
    await act(async () => mounted.render(<I18nProvider>{[1, 2].map((id) =>
      <DesktopHostSwitcherDialog key={id} open embedded onOpenChange={() => undefined} />)}</I18nProvider>));
    await act(async () => {
      for (const row of container.querySelectorAll<HTMLButtonElement>('button[aria-label="Switch to Hub only"]')) row.click();
    });
    expect(issued).toBe(1);
    expect(switches.slice(before)).toMatchObject([{ clientToken: 'token-1' }, { clientToken: 'token-1' }]);
  } finally {
    await act(async () => mounted.unmount());
    if (original) Object.defineProperty(navigator, 'locks', original);
    else Reflect.deleteProperty(navigator, 'locks');
    attached = undefined;
    requestAccess = async () => undefined;
  }
});

test('a first-use link opens the requested new window without switching the current one', async () => {
  const server = await serveTestHttp((request, response) => {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(request.url === '/health' ? { serverId: choice.serverId } : { clientToken: 'new-window-token' }));
  });
  const container = document.body.appendChild(document.createElement('div'));
  const mounted = createRoot(container);
  const before = switches.length;
  try {
    await act(async () => mounted.render(<I18nProvider><DesktopHostSwitcherDialog open embedded onOpenChange={() => undefined} /></I18nProvider>));
    const row = container.querySelector('button[aria-label="Switch to Hub only"]')!;
    await act(async () => row.parentElement!.querySelector<HTMLButtonElement>('[aria-label="Open in new window"]')!.click());
    const submit = async (link: string, completion?: Promise<unknown>) => {
      const form = container.querySelector('form')!;
      form.querySelector('input')!.value = link;
      await act(async () => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await completion;
      });
    };
    await submit('invalid');
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    expect(attached).toBeUndefined();
    await submit(`openchamber://connect?v=2&p=${Buffer.from(JSON.stringify({
      v: 2, pairingId: 'pair_1', secret: 'secret_1', candidates: [{ type: 'lan', url: server.url.toString() }],
    })).toString('base64url')}`, opened);
    expect(container.querySelector('[role="alert"]')?.textContent).toBeUndefined();
    expect(attached).toMatchObject({ nodeId: choice.id, clientToken: 'new-window-token' });
    const openedHost = await opened;
    expect(openedHost).toMatchObject({ nodeId: choice.id, serverId: choice.serverId, clientToken: 'new-window-token' });
    expect(openedHost?.apiUrl).toContain(server.url.host);
    expect(switches).toHaveLength(before);
  } finally {
    server.close();
    await act(async () => mounted.unmount());
    attached = undefined;
  }
});

test('Add instance in a switcher opened by a screen that covers the app asks for Settings over that screen', async () => {
  // Issue 8217: from the server unavailable screen the click opened Settings in document.body, under the screen.
  const overlays = document.body.appendChild(document.createElement('div'));
  const mounted = createRoot(document.body.appendChild(document.createElement('div')));
  try {
    await act(async () => {
      mounted.render(
        <I18nProvider>
          <OverlayContainerContext.Provider value={overlays}>
            <DesktopHostSwitcherDialog open embedded onOpenChange={() => undefined} />
          </OverlayContainerContext.Provider>
        </I18nProvider>,
      );
    });
    const addMachine = [...document.body.querySelectorAll<HTMLElement>('button')].find((element) => element.textContent?.trim() === 'Use another machine from here');
    await act(async () => addMachine!.click());

    expect(settingsOpen).toBe(true);
    expect(useSettingsOverlayContainer.getState().container === overlays).toBe(true);
  } finally {
    await act(async () => mounted.unmount());
  }
});

for (const [when, atOpening, atSwitching] of [
  ['already answers when the list opens', 'other', 'other'],
  ['takes the address after a good check', 'box', 'other'],
  ['never appears', 'box', 'box'],
] as const) {
  test(`switching to a saved machine when another one ${when}`, async () => {
    let answering: string = atOpening;
    const asked: string[] = [];
    const server = await serveTestHttp((request, response) => {
      asked.push(`${request.url} ${request.headers.authorization ?? ''}${request.headers['x-door'] ?? ''}`.trim());
      response.end(JSON.stringify({ serverId: answering }));
    });
    const url = server.url.toString();
    extraHosts.splice(0, extraHosts.length, { id: 'box', label: 'Box', url, apiUrl: url, clientToken: 'saved-token', requestHeaders: { 'X-Door': 'door' }, serverId: 'box' });
    const container = document.body.appendChild(document.createElement('div'));
    const mounted = createRoot(container);
    try {
      await act(async () => {
        mounted.render(<I18nProvider><DesktopHostSwitcherDialog open embedded onOpenChange={() => undefined} /></I18nProvider>);
      });
      while (isDesktopHostStatusPending('box')) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
      answering = atSwitching;
      switches.length = 0;
      const row = [...container.querySelectorAll<HTMLElement>('[role="button"], button')].find((element) => element.getAttribute('aria-label') === 'Switch to Box' || element.textContent?.includes('Box'))!;
      await act(async () => row.click());
      while (switches.length === 0) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
      openRuntime(switches[0]!);
      await runtimeFetch('/api/projects');
      const request = asked.find((line) => line.startsWith('/api/projects'));
      expect(request).toBe(atSwitching === 'box' ? '/api/projects Bearer saved-tokendoor' : '/api/projects');
      if (atSwitching !== 'box') expect(asked.filter((line) => line.includes('saved-token') || line.includes('door'))).toEqual([]);
    } finally {
      openRuntime({ apiBaseUrl: '' });
      extraHosts.length = 0;
      await act(async () => mounted.unmount());
      server.close();
    }
  });
}
