import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

test('desktop titles follow saved instance names across transport changes and retain names on read failure', async () => {
  const dom = new Window({ url: 'http://localhost:4100' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location,
    localStorage: dom.localStorage, Element: dom.Element, HTMLElement: dom.HTMLElement,
    Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => new Response('{}', { status: 503 }), originalFetch);
  const hosts = [{ id: 'remote', label: 'Build server', url: 'https://server.example' }];
  let failHostRead = false;
  Object.assign(dom, {
    __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
    __OPENCHAMBER_LOCAL_ORIGIN__: 'http://localhost:4100',
    __OPENCHAMBER_DESKTOP__: {
      invoke: async (command: string) => {
        if (command !== 'desktop_hosts_get') return null;
        if (failHostRead) throw new Error('Host storage unavailable');
        return { hosts, localOrigin: 'http://localhost:4100' };
      },
    },
  });
  const { createRoot } = await import('react-dom/client');
  const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { useWindowTitle } = await import('./useWindowTitle');
  const { I18nProvider } = await import('@/lib/i18n');
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { markMiniChatWindow } = await import('@/lib/miniChatWindow');
  const previousProjects = useProjectsStore.getState();
  useProjectsStore.setState({ activeProjectId: null });
  const root = createRoot(document.createElement('div'));
  function Harness() {
    useWindowTitle();
    return null;
  }
  try {
    switchRuntimeEndpoint({ apiBaseUrl: 'http://localhost:4100', runtimeKey: 'local' });
    await act(async () => { root.render(<I18nProvider><Harness /></I18nProvider>); });
    expect(document.title).toBe('Local | OpenChamber');

    // Windows on the same host stay apart by their project.
    await act(async () => {
      useProjectsStore.setState({ projects: [{ id: 'p', path: '/work/demo' }], activeProjectId: 'p' });
    });
    expect(document.title).toBe('demo | Local | OpenChamber');

    // A machine's own project is never the active one, so its session names it.
    await act(async () => {
      applyNodeMarks(parseNodeMarks([{ id: 'a1b2c3d4e5f6', state: 'complete', reach: 'online', projects: [{ directory: '/nodes/a1b2c3d4e5f6/srv/notes', path: '/srv/notes', name: 'notes' }] }]));
      useSessionUIStore.setState({ currentSessionId: 'on-machine', currentSessionDirectory: '/nodes/a1b2c3d4e5f6/srv/notes' });
    });
    expect(document.title).toBe('notes | Local | OpenChamber');
    await act(async () => useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null }));
    await act(async () => {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://server.example', runtimeKey: 'host:remote' });
    });
    expect(document.title).toBe('demo | Build server | OpenChamber');
    await act(async () => {
      useProjectsStore.setState({ projects: [], activeProjectId: null });
      switchRuntimeEndpoint({ apiBaseUrl: 'http://localhost:4100', runtimeKey: 'local' });
    });
    expect(document.title).toBe('Local | OpenChamber');

    await act(async () => {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://server.example', runtimeKey: 'host:remote' });
    });
    expect(document.title).toBe('Build server | OpenChamber');

    // The stable host key still names the server when its transport URL changes.
    await act(async () => {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: 'host:remote' });
      dom.dispatchEvent(new dom.Event('focus'));
    });
    expect(document.title).toBe('Build server | OpenChamber');

    hosts[0].label = 'Production';
    await act(async () => { dom.dispatchEvent(new dom.Event('focus')); });
    expect(document.title).toBe('Production | OpenChamber');
    failHostRead = true;
    await act(async () => { dom.dispatchEvent(new dom.Event('focus')); });
    expect(document.title).toBe('Production | OpenChamber');

    await act(async () => {
      switchRuntimeEndpoint({ apiBaseUrl: 'http://localhost:4100', runtimeKey: 'local' });
    });
    expect(document.title).toBe('Local | OpenChamber');

    await act(async () => { root.unmount(); });
    Object.assign(dom, { __OPENCHAMBER_ELECTRON__: undefined });
    const webRoot = createRoot(document.createElement('div'));
    await act(async () => { webRoot.render(<I18nProvider><Harness /></I18nProvider>); });
    expect(document.title).toBe('OpenChamber');
    await act(async () => { webRoot.unmount(); });

    // A Mini Chat on the same project and host stays apart from the main window in the Window menu.
    Object.assign(dom, { __OPENCHAMBER_ELECTRON__: { runtime: 'electron' } });
    markMiniChatWindow();
    useProjectsStore.setState({ projects: [{ id: 'p', path: '/work/demo' }], activeProjectId: 'p' });
    const miniChatRoot = createRoot(document.createElement('div'));
    await act(async () => { miniChatRoot.render(<I18nProvider><Harness /></I18nProvider>); });
    expect(document.title).toBe('demo | Mini Chat | Local | OpenChamber');
    await act(async () => { miniChatRoot.unmount(); });
  } finally {
    await act(async () => { root.unmount(); });
    useProjectsStore.setState(previousProjects);
    globalThis.fetch = originalFetch;
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
