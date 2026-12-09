import React, { act } from 'react';
import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { RuntimeAPIs, TrackerItem, TrackerListOptions } from '@/lib/api/types';

const dom = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
  Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
  MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
});
// The stores these modules load on import ask the runtime for data; those answers do not matter here.
globalThis.fetch = Object.assign(() => new Promise<Response>(() => {}), globalThis.fetch);

const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { createWebAPIs } = await import('../../../../web/src/api/index');
const { I18nProvider } = await import('@/lib/i18n');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { useTrackerRegistry } = await import('@/lib/trackers/registry');
const { linearLikeTrackerDescriptor } = await import('@/lib/trackers/descriptor.fixture');
const { useTrackerAuthStore } = await import('@/stores/useTrackerAuthStore');
const { useSourceBoardStore } = await import('@/stores/useSourceBoardStore');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { SyncContext, SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { MobileSourceBoard } = await import('./SourceBoardView');

const syncSystem = () => {
  const childStores = new ChildStoreManager({ seedsSessions: () => false });
  const runtimeKey = 'tracker-site-test';
  return {
    childStores, runtimeKey, sdk: OpenCode.make({ baseUrl: 'http://tracker-site.test' }), directory: '/work',
    messageLoader: new SessionMessageLoader(childStores, { runtimeKey, sdk: { getSessionMessages: async () => ({ items: [], cursor: {} }) } }),
    currentDirectory: { get: () => '/work', subscribe: () => () => {} },
  };
};

const SITE_A = 'https://a.example.com';
const SITE_B = 'https://b.example.com';
const LINK_B = `${SITE_B}/browse/PROJ-7`;

const itemOnA: TrackerItem = {
  provider: 'ext-jira',
  instance: SITE_A,
  id: 'a-7',
  identifier: 'PROJ-7',
  title: 'Site A issue',
  url: `${SITE_A}/browse/PROJ-7`,
  state: { id: 's-1', name: 'Open', category: 'todo' },
  container: { id: 'proj', key: 'PROJ', name: 'Project' },
};

// Advances the board's clock past its search debounce until it reaches the state.
const waitFor = async (reached: () => boolean) => {
  for (let round = 0; round < 20 && !reached(); round += 1) {
    await act(async () => {
      jest.advanceTimersByTime(100);
      await Promise.resolve();
    });
  }
};

let renderer: Root;
let host: HTMLDivElement;

beforeEach(() => {
  const jira = linearLikeTrackerDescriptor({ id: 'ext-jira', name: 'Jira' });
  useTrackerRegistry.setState({ ordered: [jira], byId: new Map([[jira.id, jira]]), status: 'ready', holdsList: true });
  useTrackerAuthStore.getState().setStatus('ext-jira', {
    connected: true, account: { id: 'on-a', name: 'Mona', instance: SITE_A, current: true },
  });
  jest.useFakeTimers();
  // The board's debounce asks the window for its timers; these are the fake ones.
  Object.assign(dom, { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });
  host = document.createElement('div');
  document.body.append(host);
  renderer = createRoot(host);
});

afterEach(async () => {
  await act(async () => renderer.unmount());
  host.remove();
  jest.useRealTimers();
});

test('opening B/PROJ-7 while A is active and B is disconnected never lists or previews A/PROJ-7', async () => {
  const base = createWebAPIs();
  if (!base.trackers) throw new Error('The web runtime serves trackers');
  const lists: TrackerListOptions[] = [];
  const gets: Array<{ id: string; instance: string | undefined }> = [];
  const runtime: RuntimeAPIs = {
    ...base,
    trackers: {
      ...base.trackers,
      authStatus: async () => ({ connected: true, account: { id: 'on-a', name: 'Mona', instance: SITE_A, current: true } }),
      get: async (_provider, id, instance) => {
        gets.push({ id, instance });
        if (instance === SITE_B) throw new Error(`Jira has no usable account on ${SITE_B}`);
        return { connected: true, item: itemOnA };
      },
      // A link routes to its own site on the server, which has no account for B;
      // a bare key is searched on the active site A, which has its own PROJ-7.
      list: async (_provider, options = {}) => {
        lists.push(options);
        if (options.query === LINK_B) throw new Error(`Jira has no usable account on ${SITE_B}`);
        return { connected: true, items: options.query ? [itemOnA] : [], cursor: null, hasMore: false };
      },
    },
  };
  useSourceBoardStore.getState().focusTrackerItem('ext-jira', 'PROJ-7', SITE_B, LINK_B);

  const system = syncSystem();
  await act(async () => {
    renderer.render(<I18nProvider><ThemeSystemProvider><SyncRuntimeContext.Provider value={system}><SyncContext.Provider value={system}>
      <RuntimeAPIContext.Provider value={runtime}>
        <MobileSourceBoard onLeave={() => {}} onClose={() => {}} />
      </RuntimeAPIContext.Provider>
    </SyncContext.Provider></SyncRuntimeContext.Provider></ThemeSystemProvider></I18nProvider>);
  });
  await waitFor(() => lists.some((options) => options.query === LINK_B));
  await waitFor(() => host.textContent?.includes(`Jira has no usable account on ${SITE_B}`) === true);
  system.messageLoader.dispose();
  system.childStores.disposeAll();

  expect(gets.some((read) => read.id === 'PROJ-7' && read.instance === SITE_B)).toBe(true);
  expect(gets.filter((read) => read.instance !== SITE_B)).toEqual([]);
  // The fallback search keeps B's link, so the server reads B and answers B's failure.
  expect(lists.map((options) => options.query)).toContain(LINK_B);
  expect(lists.map((options) => options.query)).not.toContain('PROJ-7');
  expect(host.textContent).not.toContain('Site A issue');
  expect(host.textContent).toContain(`Jira has no usable account on ${SITE_B}`);
});
