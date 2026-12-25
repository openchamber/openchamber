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
let renderStrip: (renaming?: boolean, layout?: 'horizontal' | 'vertical') => Promise<void>;
let renderDock: (compact: boolean) => Promise<void>;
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
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement, DOMRect: dom.DOMRect,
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
  const { SessionTabDock } = await import('./SessionTabDock');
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
  renderStrip = async (renaming = false, layout = 'horizontal') => {
    await act(async () => root.render(
      <I18nProvider>
        <ThemeSystemContext.Provider value={themeSystem}>
          <SyncRuntimeContext.Provider value={sync}>
            <SessionTabsStrip renderMenu={() => null} suppressActiveTabControls={renaming}
              orientation={layout}>
              <span>Active title</span>
            </SessionTabsStrip>
          </SyncRuntimeContext.Provider>
        </ThemeSystemContext.Provider>
      </I18nProvider>,
    ));
    await act(async () => useSessionTabsStore.setState({ tabIds: ['waiting', 'other'] }));
  };
  function Dock({ compact }: { compact: boolean }) {
    const [target, setTarget] = React.useState<HTMLDivElement | null>(null);
    return <>
      <SessionTabDock compact={compact} setHost={setTarget} />
      <SessionTabsStrip host={target ?? 'mounting'} title="Active" renderMenu={() => null}>Active</SessionTabsStrip>
    </>;
  }
  renderDock = async (compact) => {
    await act(async () => root.render(
      <I18nProvider><ThemeSystemContext.Provider value={themeSystem}>
        <SyncRuntimeContext.Provider value={sync}><Dock compact={compact} /></SyncRuntimeContext.Provider>
      </ThemeSystemContext.Provider></I18nProvider>,
    ));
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

test('opening and closing the workspace retains the tab nodes and scroll container', async () => {
  await renderStrip(false, 'vertical');
  await renderDock(true);
  const active = tab('other');
  const scroll = active.closest('.session-tabs-vertical');
  expect(scroll).not.toBeNull();
  for (const compact of [false, true]) {
    await renderDock(compact);
    expect(tab('other') === active).toBe(true);
    expect(active.closest('.session-tabs-vertical') === scroll).toBe(true);
    expect(!!active.closest('[data-rail-tabs]')).toBe(compact);
    expect(!!active.closest('[data-tabs-section]')).toBe(!compact);
    if (!compact && scroll) {
      scroll.scrollTop = 360;
      scroll.dispatchEvent(new Event('scroll'));
    }
  }
  expect(scroll?.scrollTop).toBe(360);
});

test('a shorter viewport reveals a previously visible selection without undoing manual scrolling', async () => {
  let resized = () => {};
  Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: class {
    constructor(private callback: () => void) {}
    observe(node: Element) { if (node.classList.contains('session-tabs-vertical')) resized = this.callback; }
    disconnect() {}
  } });
  await renderStrip(false, 'vertical');
  await renderDock(true);
  const selected = tab('other');
  const view = selected.closest<HTMLElement>('.session-tabs-vertical')!;
  let height = 600;
  Object.defineProperty(view, 'clientHeight', { get: () => height });
  view.getBoundingClientRect = () => new DOMRect(0, 72, 48, height);
  selected.getBoundingClientRect = () => new DOMRect(0, 72 + 500 - view.scrollTop, 48, 32);
  view.scrollTop = 100;
  resized();
  await renderDock(false);
  height = 450;
  resized();
  expect(view.scrollTop).toBe(100);
  height = 240;
  resized();
  expect(view.scrollTop).toBe(292);
  view.scrollTop = 10;
  height = 200;
  resized();
  expect(view.scrollTop).toBe(10);
});

test('vertical tabs retain selection and use a stable glyph across orientation changes', async () => {
  const glyphs = [];
  for (const layout of ['vertical', 'horizontal', 'vertical'] as const) {
    await renderStrip(false, layout);
    expect(host.querySelector('[role="tablist"]')?.getAttribute('aria-orientation')).toBe(layout);
    expect([...host.querySelectorAll('[data-session-tab]')].map((item) => item.getAttribute('data-session-tab'))).toEqual(['waiting', 'other']);
    expect(tab('other').querySelector('[role="tab"]')?.getAttribute('aria-selected')).toBe('true');
    expect(tab('waiting').querySelector('button[aria-label="Close tab"]')).not.toBeNull();
    if (layout === 'vertical') {
      expect(tab('waiting').querySelector('[role="tab"]')?.getAttribute('aria-label')).toBe('Title waiting');
      const glyph = tab('waiting').querySelector('[data-session-glyph]');
      expect(glyph?.querySelector('svg')).toBeTruthy();
      glyphs.push(glyph?.outerHTML);
    }
  }
  expect(glyphs[0]).toEqual(glyphs[1]);
});

test('both layouts append the existing draft without changing the saved tab order', async () => {
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { useSessionTabsStore } = await import('@/stores/useSessionTabsStore');
  const previous = useSessionUIStore.getState();
  try {
    useSessionUIStore.setState({ currentSessionId: null,
      newSessionDraft: { ...previous.newSessionDraft, open: true, target: 'project', directoryOverride: '/repo' } });
    for (const layout of ['vertical', 'horizontal'] as const) {
      await renderStrip(false, layout);
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(3);
      expect(host.querySelector('[data-active-session-tab]')?.hasAttribute('data-session-tab')).toBe(false);
      expect(useSessionTabsStore.getState().tabIds).toEqual(['waiting', 'other']);
    }
  } finally {
    await act(async () => useSessionUIStore.setState(previous));
  }
});

test('AI rename feedback coexists with the running ring and a pending request', async () => {
  const { runSessionTitleGeneration } = await import('@/sync/session-title-generation');
  const { switchRuntimeEndpoint, getRuntimeKey, getRuntimeApiBaseUrl } = await import('@/lib/runtime-switch');
  const { replaceGlobalSessionStatusById } = await import('@/sync/global-session-status');
  const previous = { runtimeKey: getRuntimeKey(), apiBaseUrl: getRuntimeApiBaseUrl() };
  const target = { runtimeKey: 'test', directory: '/repo', sessionID: 'other' };
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => { finish = resolve; });
  let task: Promise<void> | undefined;
  try {
    switchRuntimeEndpoint({ runtimeKey: 'test', apiBaseUrl: 'https://test.invalid' });
    await renderStrip(false, 'vertical');
    await renderDock(true);
    await act(async () => {
      replaceGlobalSessionStatusById(new Map([['other', { directory: '/repo', status: { type: 'busy' } }]]));
      task = runSessionTitleGeneration(target, () => gate);
    });
    const item = tab('other');
    const spinner = () => item.querySelector('.session-tab-state [aria-label="Generating session title..."]');
    const description = () => item.querySelector('[role="tab"]')?.getAttribute('aria-description');
    expect(spinner()).not.toBeNull();
    expect(item.querySelector('[data-session-glyph][data-session-activity-indicator="running"]')).not.toBeNull();
    expect(description()).toContain('Session active');
    expect(description()).toContain('Generating session title...');
    await setPending([['other', { permissions: [{ ...permission, sessionID: 'other' }] }]]);
    await renderDock(false);
    expect(spinner()).not.toBeNull();
    expect(item.querySelector('[data-session-glyph][aria-label="Permission required"]')).not.toBeNull();
    expect(description()).toContain('Permission required');
    expect(description()).toContain('Generating session title...');
    await act(async () => { finish(); await task; });
    expect(spinner()).toBeNull();
    expect(description()).toBe('Permission required');
  } finally {
    await act(async () => { finish(); await task; replaceGlobalSessionStatusById(new Map()); });
    switchRuntimeEndpoint(previous);
  }
});

for (const compact of [true, false]) {
  test(`live status on selected and background tabs survives ${compact ? 'collapsed' : 'expanded'} layout`, async () => {
    const { replaceGlobalSessionStatusById } = await import('@/sync/global-session-status');
    const ids = ['other', 'waiting'];
    await renderStrip(false, 'vertical');
    await renderDock(compact);
    const glyphs = ids.map(id => tab(id).querySelector<HTMLElement>('[data-session-glyph]')!);
    const original = glyphs.map(glyph => glyph.querySelector('use')?.getAttribute('href'));
    expect(glyphs[0].style.color).toContain('var(--syntax-');
    expect(glyphs[1].style.color).toBe('');
    const running = (id: string) => tab(id).querySelector('[data-session-activity-indicator="running"]');
    try {
      await act(async () => replaceGlobalSessionStatusById(new Map(ids.map(id => [id, { status: { type: 'busy' }, directory: '/repo' }]))));
      ids.forEach((id, i) => {
        expect(running(id) === glyphs[i]).toBe(true);
        expect(glyphs[i].style.color).toContain('var(--syntax-');
        expect(glyphs[i].querySelector('use')?.getAttribute('href')).toBe(original[i]);
        expect(tab(id).querySelector('[role="tab"]')?.getAttribute('aria-description')).toBe('Session active');
      });
      await setPending([['other', { permissions: [{ ...permission, sessionID: 'other' }] }], ['waiting', { forms: [form] }]]);
      expect(tab('other').querySelector('[aria-label="Permission required"]')).not.toBeNull();
      expect(tab('waiting').querySelector('[aria-label="Pending question"]')).not.toBeNull();
      expect(glyphs[0].querySelector('[data-progress-glyph="permission"]')).not.toBeNull();
      expect(glyphs[1].querySelector('[data-progress-glyph="question"]')).not.toBeNull();
      for (const id of ids) expect(tab(id).querySelector('.session-tab-state')?.childElementCount).toBe(0);
      Object.defineProperty(motion, 'matches', { value: true, configurable: true });
      await act(async () => { motion.dispatchEvent(new dom.Event('change')); });
      expect(glyphs.map(glyph => glyph.querySelector('use')?.getAttribute('href'))).toEqual(['#oc-shield', '#oc-question']);
      for (const id of ids) expect(running(id)).toBeNull();
      await setPending([]);
      for (const id of ids) expect(running(id)).not.toBeNull();
      expect(glyphs.map(glyph => glyph.querySelector('use')?.getAttribute('href'))).toEqual(original);
    } finally {
      await act(async () => replaceGlobalSessionStatusById(new Map()));
    }
    expect(glyphs[0].style.color).toContain('var(--syntax-');
    expect(glyphs[1].style.color).toBe('');
    ids.forEach((id, i) => {
      expect(running(id)).toBeNull();
      expect(tab(id).querySelector('[data-session-glyph]') === glyphs[i]).toBe(true);
    });
  });
}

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
