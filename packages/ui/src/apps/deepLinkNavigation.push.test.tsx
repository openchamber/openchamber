import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

test('a retained phone tap waits for its server, then a warm tap selects the next reply', async () => {
  const dom = new Window({ url: 'https://localhost/mobile.html' });
  const serverId = 'server-a';
  const url = 'https://phone.test';
  const action = (id: string, server = serverId) => ({
    actionId: 'tap', notification: { data: { serverId: server, sessionId: `ses_${id}`, messageId: `msg_${id}` } },
  });
  type Listener = (event: ReturnType<typeof action>) => void;
  let onTap!: (listener: Listener) => void;
  const registered = new Promise<Listener>((resolve) => { onTap = resolve; });
  const Capacitor = {
    PluginHeaders: [
      { name: 'PushNotifications', methods: [{ name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }] },
      { name: 'CapacitorHttp', methods: [{ name: 'request', rtype: 'promise' }] },
    ],
    nativeCallback: (plugin: string, method: string, options: { eventName: string }, callback: Listener) => {
      if (plugin === 'PushNotifications' && method === 'addListener' && options.eventName === 'pushNotificationActionPerformed') {
        callback(action('cold'));
        onTap(callback);
      }
      return Promise.resolve(options.eventName);
    },
    nativePromise: async (plugin: string, method: string, options: { url: string }) => {
      if (plugin !== 'CapacitorHttp' || method !== 'request') return;
      const data = options.url === `${url}/health` ? { serverId } : { authenticated: true, scope: 'client' };
      return { status: 200, data: JSON.stringify(data), headers: {}, url: options.url };
    },
  };
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, localStorage: dom.localStorage, Event: dom.Event, CustomEvent: dom.CustomEvent,
    Capacitor, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const network = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = new URL(input instanceof Request ? input.url : String(input), url).pathname;
    const id = path.match(/^\/api\/session\/(ses_cold|ses_warm)$/)?.[1];
    if (path.endsWith('/location')) return Response.json({ directory: '/projects', project: { directory: '/projects' } });
    if (!id) return Response.json({ data: [], cursor: {} });
    const directory = `/projects/${id}`;
    return Response.json({ data: {
      id, title: id, projectID: 'project', directory, location: { directory }, time: { created: 1, updated: 2 },
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    } });
  });
  const root = createRoot(document.createElement('div'));
  try {
    const { hasPendingSessionLink, openDeepLinkUrl, useDeepLinkSource } = await import('./deepLinkNavigation');
    const { useMobileDeepLinkHandlers } = await import('./useMobileDeepLinkHandlers');
    const { upsertMobileConnection } = await import('./mobileConnections');
    const { getRuntimeApiBaseUrl, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const { peekMessageFocus, settleMessageFocus } = await import('@/lib/router/messageFocus');
    const { useSessionUIStore } = await import('@/sync/session-ui-store');
    const { useProjectsStore } = await import('@/stores/useProjectsStore');
    useProjectsStore.setState({ projects: ['cold', 'warm'].map((id) => ({ id, path: `/projects/ses_${id}` })) });
    Object.assign(dom, { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' } });
    await upsertMobileConnection({ label: 'Phone', candidates: [{ kind: 'direct', url }], pushServerId: serverId });
    let listOpen = true;
    const noop = () => {};
    const Source = ({ ready }: { ready: 'offline' | 'connected' | 'initialized' }) => {
      useMobileDeepLinkHandlers({
        isTabletLayout: false, workspaceAsPanel: false, setSidebarOpen: noop,
        setSessionsSheetOpen: (open) => { listOpen = open; },
        setWorkspaceTab: noop, setWorkspaceOpen: noop, setOpenReceivedPage: noop,
        openSurface: noop, openFilesSurface: noop, openChangesSurface: noop, openSettingsSurface: noop,
        closeSurface: noop, closeGuestPage: noop, closeWorkspace: noop,
      });
      useDeepLinkSource(ready);
      return null;
    };
    const check = (id: string) => {
      expect(useSessionUIStore.getState().currentSessionId).toBe(`ses_${id}`);
      expect(useSessionUIStore.getState().currentSessionDirectory).toBe(`/projects/ses_${id}`);
      const focus = peekMessageFocus(`ses_${id}`);
      expect(focus?.messageId).toBe(`msg_${id}`);
      if (focus) settleMessageFocus(focus);
    };
    await act(async () => root.render(<Source ready="offline" />));
    const tap = await registered;
    await act(async () => {});
    expect(getRuntimeApiBaseUrl()).toBe(url);
    expect(hasPendingSessionLink()).toBe(true);
    expect(listOpen).toBe(true);
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    await act(async () => root.render(<Source ready="connected" />));
    check('cold');
    expect(listOpen).toBe(false);
    await act(async () => root.render(<Source ready="initialized" />));
    expect(peekMessageFocus('ses_cold')).toBeNull();
    await act(async () => tap(action('warm')));
    check('warm');
    expect(listOpen).toBe(false);
    listOpen = true;
    await act(async () => tap(action('unknown', 'other-server')));
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_warm');
    expect(listOpen).toBe(true);
    await act(async () => tap(action('warm')));
    expect(listOpen).toBe(false);
    listOpen = true;
    await act(async () => openDeepLinkUrl('openchamber://session/ses_cold'));
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_cold');
    expect(listOpen).toBe(true);
    await act(async () => tap(action('warm')));
    check('warm');
    expect(listOpen).toBe(false);
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
  } finally {
    await act(async () => root.unmount());
    network.mockRestore();
    await dom.happyDOM.close();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
