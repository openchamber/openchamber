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
let restoreIndicators: () => void;
let renderStrip: (renaming?: boolean) => Promise<void>;
let setPending: (entries: Array<[string, Partial<PendingBlockingRequests>]>) => Promise<void>;
let motion: ReturnType<Window['matchMedia']>;

const permission = { id: 'per_1', sessionID: 'waiting', action: 'bash', resources: [] };
const form = { id: 'frm_1', sessionID: 'waiting', title: 'Which one?' };

beforeEach(async () => {
  dom = new Window({ url: 'http://localhost' });
  motion = dom.matchMedia('(prefers-reduced-motion: reduce)');
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    matchMedia: (query: string) => query === motion.media ? motion : dom.matchMedia(query),
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
    Event: dom.Event, CustomEvent: dom.CustomEvent, MouseEvent: dom.MouseEvent, KeyboardEvent: dom.KeyboardEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    fetch: async (input: RequestInfo | URL) => {
      const path = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname;
      if (path.endsWith('/location')) return Response.json({ directory: '/repo', project: { id: 'project', directory: '/repo' } });
      if (path.endsWith('/session')) return Response.json({ data: [], cursor: {} });
      return Response.json([]);
    },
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
  const { useSessionDisplayStore } = await import('@/stores/useSessionDisplayStore');
  const { animatedActivityIndicators } = useSessionDisplayStore.getState();
  restoreIndicators = () => useSessionDisplayStore.setState({ animatedActivityIndicators });
  useSessionDisplayStore.setState({ animatedActivityIndicators: true });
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
  restoreIndicators();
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
  test(`a pending ${name} animates only its icon until it clears`, async () => {
    await renderStrip();
    await setPending([['waiting', pending]]);
    expect(dimmed('waiting')).toEqual([]);

    await second();
    expect(tab('waiting').textContent).toContain('Title waiting');
    expect(dimmed('waiting')).toEqual([]);
    const mark = tab('waiting').querySelector(`[aria-label="${label}"]`);
    expect(mark?.querySelector('[data-progress-glyph]')?.getAttribute('data-progress-glyph')).toBe(name);
    expect(tab('other').querySelector('[data-progress-glyph]')).toBeNull();
    Object.defineProperty(motion, 'matches', { value: true, configurable: true });
    await act(async () => { motion.dispatchEvent(new dom.Event('change')); });
    expect(mark?.querySelector('[data-progress-glyph]')).toBeNull();
    expect(mark?.querySelector('use')?.getAttribute('href')).toBe(name === 'permission' ? '#oc-shield' : '#oc-question');
    await setPending([]);
    expect(tab('waiting').querySelector(`[aria-label="${label}"]`)).toBeNull();
  });
}

test('the active title stays still during and after renaming a waiting tab', async () => {
  await renderStrip(true);
  await setPending([['other', { permissions: [{ ...permission, sessionID: 'other' }] }]]);
  await second();
  expect(dimmed('other')).toEqual([]);
  expect(tab('other').querySelector('[data-progress-glyph="permission"]')).not.toBeNull();

  await renderStrip(false);
  expect(dimmed('other')).toEqual([]);
  expect(tab('other').querySelector('[data-progress-glyph="permission"]')).not.toBeNull();
});

for (const perWorkspace of [false, true]) {
  test(`an archived session leaves the ${perWorkspace ? 'workspace' : 'shared'} tabs and shows its title only while open`, async () => {
    const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
    const { useSessionUIStore } = await import('@/sync/session-ui-store');
    const { useProjectsStore } = await import('@/stores/useProjectsStore');
    const { useUIStore } = await import('@/stores/useUIStore');
    const { useSessionTabsStore } = await import('@/stores/useSessionTabsStore');
    const { sessionTabsPerWorkspace } = useUIStore.getState();
    const { projects } = useProjectsStore.getState();
    const tabs = useSessionTabsStore.getState();
    const { activeSessions } = useGlobalSessionsStore.getState();
    useUIStore.setState({ sessionTabsPerWorkspace: perWorkspace });
    useProjectsStore.setState({ projects: [{ id: 'project', path: '/repo' }] });
    useSessionUIStore.setState({ currentSessionDirectory: '/repo' });
    const shown = () => [...host.querySelectorAll('[data-session-tab]')].map((element) => element.getAttribute('data-session-tab'));
    try {
      await act(async () => useGlobalSessionsStore.getState().applySnapshot(activeSessions, []));
      await renderStrip();
      expect(shown()).toEqual(['waiting', 'other']);

      const archived = activeSessions.filter(({ id }) => id === 'waiting').map((session) => ({ ...session, time: { ...session.time, archived: 2 } }));
      await act(async () => useGlobalSessionsStore.getState().applySnapshot(activeSessions.filter(({ id }) => id !== 'waiting'), archived));
      expect(shown()).toEqual(['other']);
      expect(host.textContent).not.toContain('Title waiting');

      await act(async () => useSessionUIStore.setState({ currentSessionId: 'waiting', currentSessionDirectory: '/repo' }));
      expect(shown()).toEqual(['other']);
      expect(host.querySelector('[role="tab"][data-active="true"]')?.textContent).toContain('Active title');
    } finally {
      await act(async () => {
        useUIStore.setState({ sessionTabsPerWorkspace });
        useProjectsStore.setState({ projects });
        useSessionTabsStore.setState(tabs);
        useGlobalSessionsStore.getState().applySnapshot([], []);
      });
    }
  });
}

test("a tab marks its lead's open question until it is answered", async () => {
  const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
  const asking = (answered: string[]) => act(async () => useGlobalSessionsStore.setState((state) => ({
    activeSessions: state.activeSessions.map((entry) => (entry.id === 'waiting' ? { ...entry, metadata: { openchamber: { lead: {
      at: 1, answered, digest: { questions: [{ id: 'license', title: 'Which license?', about: '', question: '', options: [], at: 7 }], updatedAt: 7 },
    } } } } : entry)),
  })));
  await renderStrip();
  await asking([]);
  expect(tab('waiting').querySelector('[aria-label="Pending question"]')).not.toBeNull();
  await setPending([['waiting', { permissions: [permission] }]]);
  expect(tab('waiting').querySelector('[aria-label="Permission required"]')).not.toBeNull();
  await setPending([]);
  await asking(['license@7']);
  expect(tab('waiting').querySelector('[aria-label="Pending question"]')).toBeNull();
});
