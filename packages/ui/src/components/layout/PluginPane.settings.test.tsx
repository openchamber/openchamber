import { expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { hostMessageSchema } from '@openchamber/sdk/schemas';
import type { GuestSettings, HostMessage } from '@openchamber/sdk';

import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { createGuestFileChannel } from '@/lib/guests/file-editor-channel';
import { useGuestOauthStore } from '@/lib/guests/oauth-store';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { I18nProvider } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { getDefaultTheme } from '@/lib/theme/themes';
import { SyncProvider } from '@/sync/sync-context';
import { PluginPane } from './PluginPane';

test('an open file editor follows its settings declaration without reloading', async () => {
  const dom = new Window({ url: 'http://guest.test', settings: { disableIframePageLoading: true } });
  const guestWindow = new Window();
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator,
    localStorage: dom.localStorage, getComputedStyle: dom.getComputedStyle.bind(dom), Event: dom.Event, MessageEvent: dom.MessageEvent,
    IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  let stored: GuestSettings = { view: 'list', title: 'Tasks' };
  let statusFails = false;
  const answer = async (input: string | URL | Request) => {
    const path = new URL(input instanceof Request ? input.url : String(input), dom.location.href).pathname;
    if (path.endsWith('/oauth/status')) {
      return statusFails ? new Response('', { status: 503 })
        : Response.json({ connected: false, account: '', hasClient: false, settings: stored, redirectUri: '' });
    }
    if (path.endsWith('/frame-grant')) return Response.json({ grant: 'grant-test', expiresAt: Date.now() + 60_000 });
    if (path === '/auth/url-token') return Response.json({ token: 'scoped-test', expiresAt: Date.now() + 60_000 });
    if (path.endsWith('/event') || path.endsWith('/events')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    return Response.json(path.endsWith('/session/active') ? {} : { data: [] });
  };
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(answer);
  const sdk = OpenCode.make({ baseUrl: 'http://sync.test', fetch: answer });
  const theme = getDefaultTheme(false);
  const themeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], setTheme: () => {}, customThemesLoading: false,
    reloadCustomThemes: async () => {}, importTheme: async () => theme, deleteImportedTheme: async () => {},
    themeMode: 'light', setThemeMode: () => {},
    lightThemeId: theme.metadata.id, darkThemeId: theme.metadata.id, setLightThemePreference: () => {}, setDarkThemePreference: () => {},
  };
  const board: InstalledGuest = {
    id: 'board', name: 'Board', icon: 'window', source: 'path', revision: 1,
    fileEditors: [{ id: 'board', title: 'Board', entry: 'editor.html', match: ['*.board'] }],
    capabilities: { requested: [], granted: [] },
  };
  const title = { type: 'text' as const, id: 'title', label: 'Title' };
  const view = (value: string) => ({ type: 'select' as const, id: 'view', label: 'View', options: [{ value, label: value }] });
  const runtimeKey = getRuntimeKey();
  const install = (guest: InstalledGuest) => useGuestsStore.getState().replaceCatalog([guest], runtimeKey);
  useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  install({ ...board, settings: [{ title: 'Board', fields: [view('list'), title] }] });
  const channel = createGuestFileChannel(
    { path: '/a.board', name: 'a.board', readOnly: false, encoding: 'text', content: '' },
    { onChange: () => {}, onSave: () => {}, onUnsupported: () => {} },
  );
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const received: HostMessage[] = [];
  const post = spyOn(guestWindow, 'postMessage').mockImplementation((data) => { received.push(hostMessageSchema.parse(data)); });
  const settings = () => received.flatMap((message) => (message.type === 'settings' ? [message.payload.settings] : [])).at(-1);
  try {
    await act(async () => root.render(
      <I18nProvider><ThemeSystemContext.Provider value={themeContext}>
        <SyncProvider sdk={sdk} directory="/visible">
          <PluginPane mode="plugin:board" surface="file" fileEditor={{ editorId: 'board', channel }} />
        </SyncProvider>
      </ThemeSystemContext.Provider></I18nProvider>,
    ));
    for (let attempt = 0; attempt < 100 && !container.querySelector('iframe'); attempt++) await act(async () => {});
    const frame = container.querySelector<HTMLIFrameElement>('iframe');
    if (!frame) throw new Error('Editor iframe did not mount');
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: guestWindow });
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data: { channel: 'openchamber.sdk', v: 1, type: 'hello' } }));
    });
    expect(settings()).toEqual({ view: 'list', title: 'Tasks' });

    stored = { view: 'grid', title: 'Tasks' };
    await act(async () => install({ ...board, revision: 2, settings: [{ title: 'Board', fields: [view('grid'), title] }] }));
    expect(settings()).toEqual({ view: 'grid', title: 'Tasks' });

    statusFails = true;
    await act(async () => install({ ...board, revision: 3, settings: [{ title: 'Board', fields: [view('list'), title] }] }));
    expect(settings()).toEqual({ title: 'Tasks' });

    await act(async () => install({ ...board, revision: 4 }));
    expect(settings()).toEqual({});
    expect(container.querySelector('iframe')).toBe(frame);

    const movedWindow = new Window();
    const movedReceived: HostMessage[] = [];
    spyOn(movedWindow, 'postMessage').mockImplementation((data) => { movedReceived.push(hostMessageSchema.parse(data)); });
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: movedWindow });
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data: { channel: 'openchamber.sdk', v: 1, type: 'hello' } }));
    });
    expect(movedReceived).toEqual([]);
    await movedWindow.happyDOM.close();
  } finally {
    await act(async () => root.unmount());
    fetch.mockRestore();
    post.mockRestore();
    useGuestOauthStore.getState().resetForRuntimeSwitch();
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    await guestWindow.happyDOM.close();
    await dom.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
