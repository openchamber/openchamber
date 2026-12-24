import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type GuestMessage, type HostMessage } from '@openchamber/sdk';
import { Window } from 'happy-dom';

const NODE = 'a1b2c3d4e5f6';
const WINDOW_DIRECTORY = '/window';

class EventSourceFixture {
  static CLOSED = 2;
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(readonly url: string) {}
  close() { this.readyState = EventSourceFixture.CLOSED; }
}

const dom = new Window({ url: 'http://machine.test', settings: { disableIframePageLoading: true } });
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, DOMParser: dom.DOMParser,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, SVGElement: dom.SVGElement, Event: dom.Event, CustomEvent: dom.CustomEvent,
  MouseEvent: dom.MouseEvent, MessageEvent: dom.MessageEvent, MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom), EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
})) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });

const guestRow = {
  id: 'prs', name: 'PRs', icon: 'apps', version: '1.0.0', entry: 'panel.html', enabled: true,
  capabilities: { requested: ['inlineWidgets'], granted: ['inlineWidgets'] },
  blocks: [{ name: 'PrCard', description: 'A pull request', args: ['url'], entry: 'blocks/pr.html' }],
};
const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
  const { pathname } = new URL(input instanceof Request ? input.url : String(input), 'http://machine.test');
  if (pathname === `/api/openchamber/nodes/${NODE}/guests`) return Response.json({ guests: [guestRow] });
  if (pathname.endsWith('/file')) return new Response('<html><head></head><body>Card</body></html>', { headers: { 'x-openchamber-file-type': 'text/html' } });
  if (pathname.endsWith('/frame-grant')) return Response.json({ grant: 'grant-test', expiresAt: Date.now() + 60_000 });
  if (pathname.endsWith('/auth/url-token')) return Response.json({ token: 'scoped-test', expiresAt: Date.now() + 60_000 });
  if (pathname === '/api/fs/home') return Response.json({ home: '/home/test' });
  if (pathname === '/api/location') return Response.json({ directory: WINDOW_DIRECTORY, project: { directory: WINDOW_DIRECTORY } });
  return Response.json([]);
});

const { createRoot } = await import('react-dom/client');
const { OpenCode } = await import('@opencode/client');
const { SyncContext, SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { opencodeClient } = await import('@/lib/opencode/client');
const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
const { useGuestsStore } = await import('@/lib/guests/store');
const { parseGuestCatalogJson } = await import('@/lib/guests/parse');
const { guestInWindow, subscribeGuests, useMachineGuestsWatch } = await import('@/lib/guests/machine-store');
const { useGuestBlockPopoverStore } = await import('@/lib/guests/block-popover');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { I18nProvider } = await import('@/lib/i18n');
const { ChatColumnActionsContext, ChatColumnIdentityContext, ChatColumnSessionContext } = await import('@/components/chat/chatColumnSession');
const { ChatGuestMachine } = await import('@/components/chat/column/ChatGuestMachine');
const { InlineWidget } = await import('@/components/chat/markdown/InlineWidget');
const { GuestBlockPopover } = await import('./GuestBlockPopover');

const theme = getDefaultTheme(false);
const themeContext = {
  currentTheme: theme, availableThemes: [theme], customThemeIds: [], setTheme: () => {}, customThemesLoading: false,
  reloadCustomThemes: async () => {}, importTheme: async () => theme, deleteImportedTheme: async () => {},
  isSystemPreference: false, setSystemPreference: () => {}, themeMode: 'light' as const, setThemeMode: () => {},
  lightThemeId: theme.metadata.id, darkThemeId: theme.metadata.id, setLightThemePreference: () => {}, setDarkThemePreference: () => {},
};
const session = (id: string, directory: string) => ({
  id, projectID: 'proj_1', directory, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});
const runtimeKey = getRuntimeKey();
const childStores = new ChildStoreManager();
const sync = {
  sdk: OpenCode.make({ baseUrl: 'http://machine.test/', fetch: globalThis.fetch }), childStores, runtimeKey, directory: WINDOW_DIRECTORY,
  messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  currentDirectory: { get: () => WINDOW_DIRECTORY, subscribe: () => () => undefined },
};
const secondary = { pinned: true, openSession: () => {}, openTimelineDialog: () => {}, focusInput: () => {} };

function SecondaryChat({ directory, guestId }: { directory: string; guestId: string }) {
  useMachineGuestsWatch(NODE);
  const claim = {
    rule: { runtimeKey, installation: {}, guestId, name: 'PrStatus', args: ['url'], urls: null, content: false,
      template: { parts: [{ text: '#4' }], action: { block: { name: 'PrCard', args: { url: '{url}' } } } } },
    args: { url: 'https://github.com/o/r/pull/4' }, values: { url: 'https://github.com/o/r/pull/4' }, link: 'https://github.com/o/r/pull/4', label: '#4',
  };
  return (
    <ChatColumnIdentityContext.Provider value="second">
      <ChatColumnSessionContext.Provider value={{ sessionId: 'ses_second', directory }}>
        <ChatColumnActionsContext.Provider value={secondary}>
          <ChatGuestMachine><InlineWidget claim={claim} openUrl={() => {}} /></ChatGuestMachine>
        </ChatColumnActionsContext.Provider>
      </ChatColumnSessionContext.Provider>
    </ChatColumnIdentityContext.Provider>
  );
}

// React commits on its own here, as in a browser: inside `act` it would hold every update until the wait ends.
const until = async (reached: () => boolean) => {
  if (reached()) return;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
  await new Promise<void>((resolve) => {
    const check = () => {
      if (!reached()) return;
      observer.disconnect();
      stop();
      resolve();
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    const stop = subscribeGuests(check);
  });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await act(async () => {});
};

let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  await act(async () => { applyNodeMarks(parseNodeMarks([{ id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: 'online', projects: [] }]) ?? []); });
  useDirectoryStore.setState({ currentDirectory: WINDOW_DIRECTORY });
  useSessionUIStore.setState({ currentSessionId: 'ses_window', currentSessionDirectory: WINDOW_DIRECTORY });
  useGuestsStore.setState({ status: 'ready', runtimeKey, guests: parseGuestCatalogJson(JSON.stringify({ guests: [guestRow] }))?.guests ?? [] });
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(async () => {
  await act(async () => { useGuestBlockPopoverStore.getState().close(); root.unmount(); });
});
afterAll(() => {
  sync.messageLoader.dispose();
  fetch.mockRestore();
  return dom.happyDOM.abort();
});

const openBlock = async (directory: string, guestId: string) => {
  useGlobalSessionsStore.setState({ entityById: new Map([
    ['ses_window', session('ses_window', WINDOW_DIRECTORY)], ['ses_second', session('ses_second', directory)],
  ]) });
  await act(async () => root.render(
    <I18nProvider><ThemeSystemContext.Provider value={themeContext}><SyncRuntimeContext.Provider value={sync}><SyncContext.Provider value={sync}>
      <SecondaryChat directory={directory} guestId={guestId} />
      <GuestBlockPopover />
    </SyncContext.Provider></SyncRuntimeContext.Provider></ThemeSystemContext.Provider></I18nProvider>,
  ));
  await until(() => guestInWindow(guestId) !== undefined);
  const link = document.querySelector<HTMLElement>('[data-oc-inline-widget] a');
  if (!link) throw new Error('The widget drew no link');
  link.getBoundingClientRect = () => new dom.DOMRect(10, 10, 60, 20);
  await act(async () => { link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
};

const readyOf = async (wrap: (message: GuestMessage) => GuestMessage | { message: GuestMessage; clicked: boolean }) => {
  await until(() => document.querySelector('[data-guest-popover-overlay] iframe') !== null);
  const frame = document.querySelector('[data-guest-popover-overlay] iframe');
  const posted: HostMessage[] = [];
  const guestWindow = { postMessage: (message: HostMessage) => { posted.push(message); }, focus: () => {} };
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: guestWindow });
  const hello = new dom.Event('message');
  Object.defineProperties(hello, {
    data: { value: wrap({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'hello' }) },
    source: { value: guestWindow },
  });
  await act(async () => { dom.dispatchEvent(hello); });
  const ready = posted.find((message) => message.type === 'ready');
  if (ready?.type !== 'ready') throw new Error('The block received no ready message');
  return ready.payload;
};

test('a block opened from a second chat on a paired machine gets that chat, while the main chat is local', async () => {
  await openBlock(`/nodes/${NODE}/repo`, `node:${NODE}:prs`);
  expect(useGuestBlockPopoverStore.getState().request?.chat).toEqual({ sessionId: 'ses_second', directory: `/nodes/${NODE}/repo`, columnId: 'second' });
  expect(await readyOf((message) => ({ message, clicked: false }))).toMatchObject({
    surface: 'block', directory: '/repo', session: { id: 'ses_second' }, block: { name: 'PrCard', placement: 'popover', args: { url: 'https://github.com/o/r/pull/4' } },
  });
});

test('a block opened from a second local chat gets that chat, not the main one', async () => {
  await openBlock('/second', 'prs');
  expect(await readyOf((message) => message)).toMatchObject({ surface: 'block', directory: '/second', session: { id: 'ses_second' } });
});

test('a block left open closes when the window moves to another server', async () => {
  await openBlock('/second', 'prs');
  expect(useGuestBlockPopoverStore.getState().request).not.toBeNull();
  await act(async () => { switchRuntimeEndpoint({ apiBaseUrl: 'http://other.test', runtimeKey: 'other' }); });
  expect(useGuestBlockPopoverStore.getState().request).toBeNull();
});
