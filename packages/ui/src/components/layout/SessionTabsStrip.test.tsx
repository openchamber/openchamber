import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';

import type { Session } from '@/lib/opencode/model';
import type { PendingBlockingRequests } from '@/sync/global-blocking-requests';

let dom: Window;
let root: Root;
let host: HTMLDivElement;
let restoreGlobals: () => void;
let renderStrip: (renaming?: boolean) => Promise<void>;
let setPending: (entries: Array<[string, Partial<PendingBlockingRequests>]>) => Promise<void>;

const permission = { id: 'per_1', sessionID: 'waiting', action: 'bash', resources: [] };
const form = { id: 'frm_1', sessionID: 'waiting', title: 'Which one?' };

beforeEach(async () => {
  dom = new Window({ url: 'http://localhost' });
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
    Event: dom.Event, CustomEvent: dom.CustomEvent, MouseEvent: dom.MouseEvent, KeyboardEvent: dom.KeyboardEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    fetch: async () => new Response('[]', { headers: { 'content-type': 'application/json' } }),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  restoreGlobals = () => {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);

  // Base UI reads the DOM globals when its modules load.
  const { I18nProvider } = await import('@/lib/i18n');
  const { SessionTabsStrip } = await import('./SessionTabsStrip');
  const { useSessionTabsStore } = await import('@/stores/useSessionTabsStore');
  const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
  const { useGlobalBlockingRequestsStore } = await import('@/sync/global-blocking-requests');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
  const { ChildStoreManager } = await import('@/sync/child-store');
  const { SessionMessageLoader } = await import('@/sync/session-message-loader');
  const { opencodeClient } = await import('@/lib/opencode/client');
  const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
  const { getDefaultTheme } = await import('@/lib/theme/themes');

  const childStores = new ChildStoreManager();
  const sync = {
    childStores, runtimeKey: 'test', sdk: OpenCode.make({ baseUrl: 'http://localhost' }),
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey: 'test' }),
    currentDirectory: { get: () => '/repo', subscribe: () => () => {} },
  };

  // SAFETY: the tab's project icon reads only `currentTheme`.
  const themeSystem = { currentTheme: getDefaultTheme(false) } as React.ContextType<typeof ThemeSystemContext>;

  const session = (id: string): Session => ({
    id, title: `Title ${id}`, projectID: 'project', directory: '/repo', cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  });
  useGlobalSessionsStore.setState({ activeSessions: [session('waiting'), session('other')] });
  useSessionUIStore.setState({ currentSessionId: 'other' });

  setPending = (entries) => act(async () => useGlobalBlockingRequestsStore.setState({
    bySession: new Map(entries.map(([id, entry]) => [id, { directory: '/repo', permissions: [], forms: [], pages: [], ...entry }])),
  }));
  renderStrip = async (renaming = false) => {
    await act(async () => root.render(
      <I18nProvider>
        <ThemeSystemContext.Provider value={themeSystem}>
          <SyncRuntimeContext.Provider value={sync}>
            <SessionTabsStrip renderMenu={() => null} suppressActiveTabControls={renaming}>
              <span>Active title</span>
            </SessionTabsStrip>
          </SyncRuntimeContext.Provider>
        </ThemeSystemContext.Provider>
      </I18nProvider>,
    ));
    await act(async () => useSessionTabsStore.setState({ tabIds: ['waiting', 'other'] }));
  };
  jest.useFakeTimers();
});

afterEach(async () => {
  await setPending([]);
  await act(async () => root.unmount());
  jest.useRealTimers();
  await dom.happyDOM.close();
  restoreGlobals();
});

const second = () => act(async () => { jest.advanceTimersByTime(1000); });
const tab = (id: string) => {
  const element = host.querySelector<HTMLElement>(`[data-session-tab="${id}"]`);
  if (!element) throw new Error(`Expected the ${id} tab`);
  return element;
};
const dimmed = (id: string) => [...tab(id).querySelectorAll('.waiting-dim')];

for (const [name, pending, label] of [
  ['permission', { permissions: [permission] }, 'Permission required'],
  ['question', { forms: [form] }, 'Pending question'],
] as const) {
  test(`a pending ${name} blinks only the tab's title and status mark until it clears`, async () => {
    await renderStrip();
    await setPending([['waiting', pending]]);
    expect(dimmed('waiting')).toEqual([]);

    await second();
    const [title, mark, ...rest] = dimmed('waiting');
    expect(rest).toEqual([]);
    expect(title?.textContent).toBe('Title waiting');
    expect(title?.querySelector('button')).toBeNull();
    expect(mark?.getAttribute('aria-label')).toBe(label);
    expect(dimmed('other')).toEqual([]);

    await second();
    expect(dimmed('waiting')).toEqual([]);

    await second();
    expect(dimmed('waiting')).toHaveLength(2);
    await setPending([]);
    expect(dimmed('waiting')).toEqual([]);
    await second();
    expect(dimmed('waiting')).toEqual([]);
  });
}

test('the rename field on a waiting tab stays still while its status mark blinks', async () => {
  await renderStrip(true);
  await setPending([['other', { permissions: [{ ...permission, sessionID: 'other' }] }]]);
  await second();
  expect(dimmed('other').map((element) => element.getAttribute('aria-label'))).toEqual(['Permission required']);

  await renderStrip(false);
  expect(dimmed('other')).toHaveLength(2);
});
