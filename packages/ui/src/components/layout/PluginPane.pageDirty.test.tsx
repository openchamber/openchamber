import { expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { hostMessageSchema } from '@openchamber/sdk/schemas';
import type { GuestMessage, HostMessage } from '@openchamber/sdk';

import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { getDefaultTheme } from '@/lib/theme/themes';
import { I18nProvider } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import {
  getActiveDirtyGuestPage,
  hasActiveDirtyGuestPage,
  resetGuestPageDirtyForRuntimeSwitch,
  useGuestPageDirtyStore,
} from '@/lib/guests/page-dirty';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { SyncProvider } from '@/sync/sync-context';
import { PluginPane } from './PluginPane';

test('PluginPane gates pageDirtyGuard to surface="page", preserves across rerenders, and clears on close/reload/disable', async () => {
  const dom = new Window({ url: 'http://page-dirty.test', settings: { disableIframePageLoading: true } });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    Event: dom.Event,
    MessageEvent: dom.MessageEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }

  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const target = String(input instanceof Request ? input.url : input);
    if (target.includes('/frame-grant')) return Response.json({ grant: 'grant-test', expiresAt: Date.now() + 60_000 });
    if (target.includes('/auth/url-token')) return Response.json({ token: 'scoped-test', expiresAt: Date.now() + 60_000 });
    if (target.includes('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    return Response.json({ data: [] });
  });
  const sdk = OpenCode.make({
    baseUrl: 'http://sync.test',
    fetch: async (request) => {
      const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
      if (path.endsWith('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
      return Response.json(path.endsWith('/session/active') ? {} : { data: [] });
    },
  });

  const lightTheme = getDefaultTheme(false);
  const darkTheme = getDefaultTheme(true);
  const makeThemeContext = (theme: typeof lightTheme): ThemeContextValue => ({
    currentTheme: theme,
    availableThemes: [lightTheme, darkTheme],
    customThemeIds: [],
    setTheme: () => {},
    customThemesLoading: false,
    reloadCustomThemes: async () => {},
    importTheme: async () => theme,
    deleteImportedTheme: async () => {},
    isSystemPreference: false,
    setSystemPreference: () => {},
    themeMode: theme.metadata.variant === 'dark' ? 'dark' : 'light',
    setThemeMode: () => {},
    lightThemeId: lightTheme.metadata.id,
    darkThemeId: darkTheme.metadata.id,
    setLightThemePreference: () => {},
    setDarkThemePreference: () => {},
  });

    const guest: InstalledGuest = {
    id: 'cfg-page',
    name: 'Config Editor',
    pageTitle: 'Config Editor',
    icon: 'window',
    entry: 'panel/index.html',
    pageEntry: 'page/index.html',
    pageMobile: true,
    source: 'path',
    capabilities: { requested: ['sessions'], granted: ['sessions'] },
  };
  const runtimeKey = getRuntimeKey();
  resetGuestPageDirtyForRuntimeSwitch();
  useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  useGuestsStore.getState().replaceCatalog([guest], runtimeKey);
  useUIStore.setState({ openGuestPageId: 'cfg-page' });

  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const restores: Array<() => void> = [];
  let dismissedCount = 0;

  const renderPane = (surface: 'page' | 'panel', theme = lightTheme) => act(async () => root.render(
    <I18nProvider>
      <ThemeSystemContext.Provider value={makeThemeContext(theme)}>
        <SyncProvider sdk={sdk} directory="/repo">
          <PluginPane
            mode="plugin:cfg-page"
            surface={surface}
            item={null}
            onDismiss={() => {
              dismissedCount += 1;
              useUIStore.getState().setOpenGuestPage(null);
            }}
          />
        </SyncProvider>
      </ThemeSystemContext.Provider>
    </I18nProvider>,
  ));

  const waitForFrame = async () => {
    for (let attempt = 0; attempt < 50 && !container.querySelector('iframe'); attempt++) {
      await act(async () => { await Promise.resolve(); });
    }
    const frame = container.querySelector<HTMLIFrameElement>('iframe');
    if (!frame) throw new Error('Guest iframe did not mount');
    return frame;
  };

  try {
    // 1. Non-page surface does not advertise pageDirtyGuard and ignores page-dirty messages.
    await renderPane('panel');
    const panelFrame = await waitForFrame();
    const panelWindow = new Window();
    restores.push(() => { void panelWindow.happyDOM.close(); });
    Object.defineProperty(panelFrame, 'contentWindow', { configurable: true, value: panelWindow });
    const panelFrameWindow = panelFrame.contentWindow;
    if (!panelFrameWindow) throw new Error('Panel window missing');
    const panelReceived: HostMessage[] = [];
    const panelPost = spyOn(panelFrameWindow, 'postMessage').mockImplementation((data) => {
      panelReceived.push(hostMessageSchema.parse(data));
    });
    restores.push(() => panelPost.mockRestore());

    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { source: panelFrameWindow, data: { channel: 'openchamber.sdk', v: 1, type: 'hello' } }));
    });
    const panelReady = panelReceived.find((message) => message.type === 'ready');
    expect(panelReady?.type === 'ready' && panelReady.payload.features?.pageDirtyGuard).toBeUndefined();

    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        source: panelFrameWindow,
        data: { channel: 'openchamber.sdk', v: 1, type: 'page-dirty', payload: { dirty: true, reason: 'ignored' } } satisfies GuestMessage,
      }));
    });
    expect(hasActiveDirtyGuestPage()).toBe(false);

    // 2. surface="page" advertises pageDirtyGuard and arms the guard.
    await renderPane('page');
    const pageFrame = await waitForFrame();
    const pageWindow = new Window();
    restores.push(() => { void pageWindow.happyDOM.close(); });
    Object.defineProperty(pageFrame, 'contentWindow', { configurable: true, value: pageWindow });
    const pageFrameWindow = pageFrame.contentWindow;
    if (!pageFrameWindow) throw new Error('Page window missing');
    const pageReceived: HostMessage[] = [];
    const pagePost = spyOn(pageFrameWindow, 'postMessage').mockImplementation((data) => {
      pageReceived.push(hostMessageSchema.parse(data));
    });
    restores.push(() => pagePost.mockRestore());

    const sendPage = async (message: GuestMessage) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent('message', { source: pageFrameWindow, data: message }));
      });
    };

    await act(async () => { pageFrame.dispatchEvent(new Event('load')); });
    await sendPage({ channel: 'openchamber.sdk', v: 1, type: 'hello' });
    const pageReady = [...pageReceived].reverse().find((message) => message.type === 'ready');
    expect(pageReady?.type === 'ready' && pageReady.payload.features?.pageDirtyGuard).toBe(true);

    await sendPage({ channel: 'openchamber.sdk', v: 1, type: 'page-dirty', payload: { dirty: true, reason: '3 rules\u202e modified' } });
    expect(hasActiveDirtyGuestPage()).toBe(true);
    expect(getActiveDirtyGuestPage()?.reason).toBe('3 rules modified');

    // Theme rerender preserves both dirty state and live workspace subscription delivery without tearing down the bridge.
    await sendPage({ channel: 'openchamber.sdk', v: 1, type: 'workspace-subscribe', id: 'sub-req-1', payload: { subscriptionId: 'sub-1', query: { kind: 'projects' } } });
    expect(pageReceived.find((message) => message.type === 'result' && message.id === 'sub-req-1')).toMatchObject({ ok: true });
    await renderPane('page', darkTheme);
    expect(hasActiveDirtyGuestPage()).toBe(true);
    const workspacePushesBefore = pageReceived.filter((message) => message.type === 'workspace').length;
    const prevProjects = useProjectsStore.getState().projects;
    const prevHasSnapshot = useProjectsStore.getState().hasServerSnapshot;
    await act(async () => {
      useProjectsStore.setState({ hasServerSnapshot: true, projects: [...prevProjects, { id: 'proj-rerender', path: '/tmp/rerender', label: 'Rerender' }] });
      await Promise.resolve();
    });
    expect(pageReceived.filter((message) => message.type === 'workspace').length).toBeGreaterThan(workspacePushesBefore);
    useProjectsStore.setState({ hasServerSnapshot: prevHasSnapshot, projects: prevProjects });

    // Explicit host.close() clears dirty and dismisses without prompting.
    await sendPage({ channel: 'openchamber.sdk', v: 1, type: 'close', id: 'close-1' });
    expect(dismissedCount).toBe(1);
    expect(useUIStore.getState().openGuestPageId).toBeNull();
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    expect(hasActiveDirtyGuestPage()).toBe(false);

    // Re-dirty, then inner guest navigation/reload (oc:guest-retired from guestFrameShell) clears dirty and severs the retired frame.
    useUIStore.setState({ openGuestPageId: 'cfg-page' });
    await sendPage({ channel: 'openchamber.sdk', v: 1, type: 'page-dirty', payload: { dirty: true, reason: 'before retire' } });
    expect(hasActiveDirtyGuestPage()).toBe(true);
    const tokenBeforeRetire = getActiveDirtyGuestPage()?.documentToken;
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { data: 'oc:guest-retired', source: pageFrameWindow }));
    });
    expect(hasActiveDirtyGuestPage()).toBe(false);
    await sendPage({ channel: 'openchamber.sdk', v: 1, type: 'page-dirty', payload: { dirty: true, reason: 'from retired frame' } });
    expect(hasActiveDirtyGuestPage()).toBe(false);

    // A fresh revision mounts a new isolated frame with a new document token; disabling clears dirty and dismisses without prompting.
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([{ ...guest, revision: 2 }], runtimeKey);
    });
    const nextFrame = await waitForFrame();
    const nextWindow = new Window();
    restores.push(() => { void nextWindow.happyDOM.close(); });
    Object.defineProperty(nextFrame, 'contentWindow', { configurable: true, value: nextWindow });
    const nextFrameWindow = nextFrame.contentWindow;
    if (!nextFrameWindow) throw new Error('Next frame window missing');
    const nextPost = spyOn(nextFrameWindow, 'postMessage').mockImplementation((data) => {
      pageReceived.push(hostMessageSchema.parse(data));
    });
    restores.push(() => nextPost.mockRestore());
    const sendNext = async (message: GuestMessage) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent('message', { source: nextFrameWindow, data: message }));
      });
    };
    await sendNext({ channel: 'openchamber.sdk', v: 1, type: 'hello' });
    await sendNext({ channel: 'openchamber.sdk', v: 1, type: 'page-dirty', payload: { dirty: true, reason: 'restored draft' } });
    await act(async () => { nextFrame.dispatchEvent(new Event('load')); });
    expect(hasActiveDirtyGuestPage()).toBe(true);
    expect(getActiveDirtyGuestPage()?.reason).toBe('restored draft');
    expect(getActiveDirtyGuestPage()?.documentToken).not.toBe(tokenBeforeRetire);
    await act(async () => {
      useGuestsStore.getState().replaceCatalog([{ ...guest, revision: 2, enabled: false }], runtimeKey);
    });
    expect(hasActiveDirtyGuestPage()).toBe(false);
    expect(useUIStore.getState().openGuestPageId).toBeNull();
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
  } finally {
    await act(async () => root.unmount());
    for (const restore of restores) restore();
    fetch.mockRestore();
    resetGuestPageDirtyForRuntimeSwitch();
    useUIStore.setState({ openGuestPageId: null });
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    await dom.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
