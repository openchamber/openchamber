import { expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { hostMessageSchema } from '@openchamber/sdk/schemas';
import type { GuestLinkItem, GuestMessage, HostMessage } from '@openchamber/sdk';

import { ExtensionBlockFrame } from '@/components/chat/uiBlocks/ExtensionBlockFrame';
import { ChatColumnSessionContext } from '@/components/chat/chatColumnSession';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { getDefaultTheme } from '@/lib/theme/themes';
import { I18nProvider } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useGuestItemStore } from '@/lib/guests/item-store';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { useWorkflowRunsStore } from '@/lib/workflows/store';
import { useWorkflowPanelStore } from '@/lib/workflows/panel-selection';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { SyncProvider } from '@/sync/sync-context';
import { PluginPane } from './PluginPane';

// A claimed link opens the extension's rail panel with the link as its item.
// A block of the same extension already in the chat comes first in the tree,
// and must leave the parked item to the panel.
test('a local block can read workflow runs and leaves parked link items for the rail panel', async () => {
  const dom = new Window({ url: 'http://guest.test', settings: { disableIframePageLoading: true } });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator,
    localStorage: dom.localStorage, getComputedStyle: dom.getComputedStyle.bind(dom), Event: dom.Event, MessageEvent: dom.MessageEvent,
    IS_REACT_ACT_ENVIRONMENT: true, WebSocket: undefined })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : null;
    const target = request?.url ?? String(input);
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    const { pathname, searchParams } = new URL(target, dom.location.href);
    if (method === 'GET' && pathname === '/api/session-warming') {
      return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
    }
    if (target.includes('/frame-grant')) return Response.json({ grant: 'grant-test', expiresAt: Date.now() + 60_000 });
    if (target.includes('/auth/url-token')) return Response.json({ token: 'scoped-test', expiresAt: Date.now() + 60_000 });
    if (target.includes('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    if (method === 'GET' && pathname === '/api/openchamber/workflows' && searchParams.get('sessionId') === 'ses_block') {
      return Response.json({ runs: [{
        id: 'run', parentSessionId: 'ses_block', directory: '/pinned', name: 'Review', description: '',
        state: 'completed', attempt: 1, createdAt: 1, currentPhase: null, phases: [], agents: [], logs: [],
      }] });
    }
    if (method === 'POST' && pathname === '/api/guests/tracker/workflow-reads') {
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : await request?.json();
      expect(body).toMatchObject({ operation: 'list', sessionId: 'ses_block', storageId: 'tracker-installation' });
      return Response.json({
        kind: 'workflow-runs', sessionId: 'ses_block', state: 'ready', runsTotal: 1, complete: true,
        runs: [{
          id: 'run', sessionId: 'ses_block', name: 'Review', description: '', state: 'completed', attempt: 1, createdAt: 1,
          startedAt: null, endedAt: null, currentPhase: null, phases: [], agents: [], agentsTotal: 0,
        }],
      });
    }
    return Response.json({ data: [] });
  });
  const sdk = OpenCode.make({ baseUrl: 'http://sync.test', fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    return Response.json(path.endsWith('/session/active') ? {} : { data: [] });
  } });
  const theme = getDefaultTheme(false);
  const themeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], setTheme: () => {}, customThemesLoading: false,
    reloadCustomThemes: async () => {}, importTheme: async () => theme, deleteImportedTheme: async () => {},
    isSystemPreference: false, setSystemPreference: () => {}, themeMode: 'light', setThemeMode: () => {},
    lightThemeId: theme.metadata.id, darkThemeId: theme.metadata.id, setLightThemePreference: () => {}, setDarkThemePreference: () => {},
  };
  const tracker: InstalledGuest = {
    id: 'tracker', name: 'Tracker', icon: 'window', entry: 'panel/index.html', source: 'path', storageId: 'tracker-installation',
    capabilities: { requested: ['workflows'], granted: ['workflows'] },
  };
  const block = { guestId: 'tracker', name: 'card', description: 'Card', args: [], entry: 'panel/block.html' };
  const pinnedColumn = { sessionId: 'ses_block', directory: '/pinned' };
  const link: GuestLinkItem = { kind: 'link', identifier: 'DEMO-12', url: 'https://tracker.example/DEMO-12' };
  const runtimeKey = getRuntimeKey();
  useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  useGuestsStore.getState().replaceCatalog([tracker], runtimeKey);
  useGuestItemStore.setState({ pendingItemByGuest: {} });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const windows: Window[] = [];
  const restores: Array<() => void> = [];
  // Strict Mode runs the panel's mount effect twice, as the app does in development.
  const render = (withPanel: boolean, panelOpen = true) => root.render(
    <React.StrictMode><I18nProvider><ThemeSystemContext.Provider value={themeContext}>
      <SyncProvider sdk={sdk} directory="/visible">
        <ChatColumnSessionContext.Provider value={pinnedColumn}>
          <ExtensionBlockFrame block={block} args={{}} complete answered={null} answer={async () => {}} />
        </ChatColumnSessionContext.Provider>
        {withPanel ? <PluginPane mode="plugin:tracker" panelOpen={panelOpen} /> : null}
      </SyncProvider>
    </ThemeSystemContext.Provider></I18nProvider></React.StrictMode>,
  );
  // What each frame is told since its `hello`, or since it was last read: the `ready` and `item` it gets.
  const received = new Map<HTMLIFrameElement, HostMessage[]>();
  const guestFrame = async (entry: string) => {
    const frame = [...container.querySelectorAll<HTMLIFrameElement>('iframe')].find((candidate) => candidate.srcdoc.includes(`/${entry}`));
    if (!frame) throw new Error(`${entry} frame did not mount`);
    if (!received.has(frame)) {
      const guestWindow = new Window();
      windows.push(guestWindow);
      Object.defineProperty(frame, 'contentWindow', { configurable: true, value: guestWindow });
      const frameWindow = frame.contentWindow;
      if (!frameWindow) throw new Error('Guest window is missing');
      const messages: HostMessage[] = [];
      received.set(frame, messages);
      const post = spyOn(frameWindow, 'postMessage').mockImplementation((data) => { messages.push(hostMessageSchema.parse(data)); });
      restores.push(() => post.mockRestore());
      await act(async () => {
        window.dispatchEvent(new MessageEvent('message', { source: frameWindow, data: { channel: 'openchamber.sdk', v: 1, type: 'hello' } }));
      });
    }
    return frame;
  };
  const itemsSentTo = async (entry: string) => (
    (received.get(await guestFrame(entry)) ?? []).splice(0).flatMap((message) => (
      message.type === 'ready' ? [message.payload.item] : message.type === 'item' ? [message.payload.item] : []
    ))
  );
  const previousSessions = useGlobalSessionsStore.getState();
  const { currentDirectory } = useDirectoryStore.getState();
  const { agentWorkflowFeatureAvailable, agentWorkflowToolEnabled } = useUIStore.getState();
  try {
    useDirectoryStore.setState({ currentDirectory: '/visible' });
    await act(async () => render(false));
    // The click parks the link and opens the panel in the same turn.
    await act(async () => {
      useGuestItemStore.getState().setPendingItem('tracker', link);
      render(true);
    });
    for (let attempt = 0; attempt < 100 && container.querySelectorAll('iframe').length < 2; attempt++) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    }
    expect(await itemsSentTo('panel/block.html')).toEqual([null, null]);
    expect(await itemsSentTo('panel/index.html')).toEqual([link, link]);
    expect(useGuestItemStore.getState().pendingItemByGuest).toEqual({});
    const frame = await guestFrame('panel/block.html');
    const list: GuestMessage = {
      channel: 'openchamber.sdk', v: 1, type: 'workflow-runs-list', id: 'workflow-list', payload: { sessionId: 'ses_block' },
    };
    await act(async () => {
      useGlobalSessionsStore.getState().applySnapshot([{
        id: 'ses_block', projectID: 'project', directory: '/pinned', title: 'Card', time: { created: 1, updated: 1 },
        cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      }], []);
      useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
      window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data: list }));
    });
    expect(received.get(frame)?.find((message) => message.type === 'result' && message.id === list.id)).toMatchObject({
      ok: true, payload: { kind: 'workflow-runs', state: 'ready', sessionId: 'ses_block', runs: [{ id: 'run' }], runsTotal: 1, complete: true },
    });
    const open: GuestMessage = {
      channel: 'openchamber.sdk', v: 1, type: 'workflow-run-open', id: 'workflow-open', payload: { sessionId: 'ses_block', runId: 'run' },
    };
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data: open }));
    });
    expect(received.get(frame)?.find((message) => message.type === 'result' && message.id === open.id)).toMatchObject({
      ok: false, code: 'HOST_REJECTED',
    });
    expect(useWorkflowPanelStore.getState().selectedBySession).toEqual({});
    expect(useGuestItemStore.getState().pendingItemByGuest).toEqual({});
    await act(async () => render(true, false));
    await act(async () => render(true, true));
    expect(await itemsSentTo('panel/index.html')).toEqual([null, null]);
    await act(async () => render(true, false));
    const nextLink: GuestLinkItem = { ...link, identifier: 'DEMO-13' };
    await act(async () => {
      useGuestItemStore.getState().setPendingItem('tracker', nextLink);
      render(true, true);
    });
    expect(await itemsSentTo('panel/index.html')).toEqual([nextLink, nextLink]);
  } finally {
    await act(async () => root.unmount());
    for (const restore of restores) restore();
    fetch.mockRestore();
    useDirectoryStore.setState({ currentDirectory });
    useGlobalSessionsStore.setState(previousSessions);
    useUIStore.setState({ agentWorkflowFeatureAvailable, agentWorkflowToolEnabled });
    useWorkflowRunsStore.getState().reset();
    useGuestItemStore.setState({ pendingItemByGuest: {} });
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    for (const guestWindow of windows) await guestWindow.happyDOM.close();
    await dom.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
