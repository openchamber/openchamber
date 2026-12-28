import { afterAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
  window: browser, document: browser.document, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  localStorage: browser.localStorage, Element: browser.Element, HTMLElement: browser.HTMLElement,
  Node: browser.Node, Event: browser.Event, KeyboardEvent: browser.KeyboardEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { value, configurable: true });
}
// The store graph starts directory work on import; keep it off the network. A settings
// answer with a body resets the instance fields it omits, overviewFeatureAvailable too.
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input) => (
  String(input instanceof Request ? input.url : input).includes('/api/config/settings')
    ? new Response(null, { status: 204 })
    : Response.json({ data: [], project: { directory: '/project' } })
);
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { createWebAPIs } = await import('../../../web/src/api/index');
const { getEffectiveShortcutCombo, shortcutRegistry, ShortcutDispatcher } = await import('@/lib/shortcuts');
const { useUIStore } = await import('@/stores/useUIStore');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { usePaletteShortcuts } = await import('./usePaletteShortcuts');

afterAll(async () => {
  globalThis.fetch = originalFetch;
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

function PaletteShortcutOwner() {
  usePaletteShortcuts();
  return null;
}

test('the Context shortcut closes the tab it opened', async () => {
  const previous = useUIStore.getState();
  const previousDirectory = useDirectoryStore.getState();
  const previousSession = useSessionUIStore.getState();
  const root = createRoot(document.createElement('div'));
  try {
    useDirectoryStore.setState({ currentDirectory: '/repo' });
    useUIStore.setState({ contextPanelByDirectory: {} });
    await act(async () => root.render(<RuntimeAPIContext.Provider value={createWebAPIs()}><I18nProvider><PaletteShortcutOwner /></I18nProvider></RuntimeAPIContext.Provider>));
    const press = () => act(async () => { shortcutRegistry.invoke('show_context_usage'); });
    const panel = () => useUIStore.getState().contextPanelByDirectory['/repo'];
    await press();
    expect(panel()?.isOpen).toBe(true);
    expect(panel()?.tabs.map((tab) => tab.mode)).toEqual(['context']);
    await press();
    expect(panel()?.isOpen).toBe(false);

    useSessionUIStore.setState({
      currentSessionId: null,
      newSessionDraft: { ...previousSession.newSessionDraft, open: true, target: 'chat', preparedChatDirectory: '/chats/draft' },
    });
    for (const [actionId, mode] of [['show_context_usage', 'context'], ['open_notes', 'notes']] as const) {
      await act(async () => { shortcutRegistry.invoke(actionId); });
      const chatPanel = useUIStore.getState().contextPanelByDirectory['/chats/draft'];
      expect(chatPanel?.tabs.find((tab) => tab.id === chatPanel.activeTabId)?.mode).toBe(mode);
      expect(panel()?.isOpen).toBe(false);
    }
  } finally {
    await act(async () => root.unmount());
    useSessionUIStore.setState(previousSession, true);
    useUIStore.setState(previous, true);
    useDirectoryStore.setState(previousDirectory, true);
  }
});

const key = (letter: string) => new KeyboardEvent('keydown', { key: letter, code: `Key${letter.toUpperCase()}` });

test('a saved Overview sequence lets its first key through while Overview is off and opens it once re-enabled', async () => {
  const previous = useUIStore.getState();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const dispatcher = new ShortcutDispatcher({
    registry: shortcutRegistry,
    getBinding: (actionId) => getEffectiveShortcutCombo(actionId, useUIStore.getState().shortcutOverrides),
  });
  try {
    useUIStore.setState({ overviewFeatureAvailable: false, isOverviewOpen: false, shortcutOverrides: { open_overview: 'g o' } });
    await act(async () => root.render(<RuntimeAPIContext.Provider value={createWebAPIs()}><I18nProvider><PaletteShortcutOwner /></I18nProvider></RuntimeAPIContext.Provider>));

    expect(dispatcher.dispatch(key('g'))).toBe(false);
    expect(dispatcher.hasActivePrefix()).toBe(false);

    await act(async () => useUIStore.getState().setOverviewFeatureAvailable(true));
    expect(dispatcher.dispatch(key('g'))).toBe(true);
    expect(dispatcher.dispatch(key('o'))).toBe(true);
    expect(useUIStore.getState().isOverviewOpen).toBe(true);

    expect(dispatcher.dispatch(key('g'))).toBe(true);
    await act(async () => useUIStore.getState().setOverviewFeatureAvailable(false));
    expect(dispatcher.hasActivePrefix()).toBe(false);
    expect(useUIStore.getState().shortcutOverrides.open_overview).toBe('g o');

    // Off and back on mid-sequence: the second key no longer finishes the old first chord.
    await act(async () => useUIStore.getState().setOverviewFeatureAvailable(true));
    useUIStore.setState({ isOverviewOpen: false });
    expect(dispatcher.dispatch(key('g'))).toBe(true);
    await act(async () => useUIStore.getState().setOverviewFeatureAvailable(false));
    await act(async () => useUIStore.getState().setOverviewFeatureAvailable(true));
    expect(dispatcher.dispatch(key('o'))).toBe(false);
    expect(useUIStore.getState().isOverviewOpen).toBe(false);
  } finally {
    await act(async () => root.unmount());
    document.body.replaceChildren();
    useUIStore.setState(previous, true);
  }
});
