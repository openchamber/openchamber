import { afterAll, afterEach, expect, mock, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { DesktopHost, HostProbeResult } from '@/lib/desktopHosts';

const dom = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: dom, document: dom.document, navigator: dom.navigator,
  Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
  Event: dom.Event, MouseEvent: dom.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true,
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
const browserHost: DesktopHost = { id: 'browser', label: 'Browser server', url: 'https://server.example.test', proxyBrowser: true };
const browserWindowOpens: string[] = [];
let browserProbeCalls = 0;
let plainStatus: HostProbeResult['status'] = 'unreachable';
let releaseBackground!: () => void;
const background = new Promise<void>((resolve) => { releaseBackground = resolve; });
const directOptions: unknown[] = [];
let directCalls = 0;
const switches: Array<{ relay?: unknown; apiBaseUrl: string }> = [];
let relayCalls = 0;

const desktop = await import('@/lib/desktop');
mock.module('@/lib/desktop', () => ({ ...desktop, isDesktopShell: () => true, isElectronShell: () => true }));
const hosts = await import('@/lib/desktopHosts');
mock.module('@/lib/desktopHosts', () => ({
  ...hosts,
  desktopHostsGet: async () => ({ hosts: [host, plainHost, browserHost], defaultHostId: 'local', localOrigin: 'http://localhost' }),
  desktopOpenNewWindowForHost: async (id: string) => { browserWindowOpens.push(id); },
  desktopLocalClientTokenGet: async () => 'local-token',
  desktopHostProbe: async (url: string, options: unknown): Promise<HostProbeResult> => {
    if (url === browserHost.url) {
      browserProbeCalls += 1;
      return { status: 'unreachable', latencyMs: 1 };
    }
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
mock.module('@/lib/runtime-switch', () => ({
  ...runtime, switchRuntimeEndpoint: (config: { relay?: unknown; apiBaseUrl: string }) => { switches.push(config); },
}));
mock.module('@/lib/desktopRelayRestore', () => ({ scheduleDesktopHostCandidateRefresh: () => undefined }));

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

test('selecting an opted-in host opens its web app window without waiting for a native probe', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const mounted = createRoot(container);
  browserWindowOpens.length = 0;
  browserProbeCalls = 0;
  switches.length = 0;
  try {
    await act(async () => mounted.render(<I18nProvider><DesktopHostSwitcherDialog open embedded onOpenChange={() => undefined} /></I18nProvider>));
    const callsBeforeClick = directCalls;
    expect(browserProbeCalls).toBe(1);
    const row = [...container.querySelectorAll<HTMLElement>('[role="button"], button')]
      .find((element) => element.textContent?.includes(browserHost.label));
    await act(async () => row!.click());
    expect(browserWindowOpens).toEqual([browserHost.id]);
    expect(directCalls).toBe(callsBeforeClick);
    expect(browserProbeCalls).toBe(1);
    expect(switches).toHaveLength(0);
  } finally {
    await act(async () => mounted.unmount());
  }
});

test('the opted-in action opens while blocked and uses the same browser window route', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const mounted = createRoot(container);
  browserWindowOpens.length = 0;
  try {
    await act(async () => mounted.render(<I18nProvider><DesktopHostSwitcherDialog open embedded onOpenChange={() => undefined} /></I18nProvider>));
    const action = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.getAttribute('aria-label') === 'Open in new window' && button.parentElement?.parentElement?.textContent?.includes(browserHost.label));
    expect(action?.disabled).toBe(false);
    await act(async () => action!.click());
    expect(browserWindowOpens).toEqual([browserHost.id]);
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
