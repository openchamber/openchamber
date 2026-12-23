import React, { act } from 'react';
import { afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { Metadata, Session } from '@/lib/opencode/model';

const NOW = Date.now();
const HOUR = 60 * 60 * 1000;

const session = (id: string, title: string, time: Partial<Session['time']> = {}, metadata?: Metadata): Session => ({
  id, directory: '/repo', projectID: 'project', title, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: NOW - HOUR, updated: NOW - HOUR, ...time },
  metadata,
});

const inWork = (extra: Record<string, Metadata[string]> = {}): Metadata => ({ openchamber: { work: { state: 'open', openedAt: 1 }, ...extra } });

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

test('the page sums up, lists what waits first, and asks before marking everything done', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver, KeyboardEvent: dom.KeyboardEvent, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  };
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => Response.json({}), originalFetch);

  const { createRoot } = await import('react-dom/client');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../web/src/api/index');
  const { I18nProvider } = await import('@/lib/i18n');
  const { TooltipProvider } = await import('@/components/ui/tooltip');
  const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
  const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
  const { useUIStore } = await import('@/stores/useUIStore');
  const { useBackgroundImagesStore } = await import('@/sync/background-images');
  const { useGlobalBlockingRequestsStore } = await import('@/sync/global-blocking-requests');
  const { useReceivedPagesStore } = await import('@/components/chat/sharePages/received/receivedPagesStore');
  const { useNodesStore, parseNodeMarks } = await import('@/lib/locations/nodes-store');
  const { OverviewPage } = await import('./OverviewView');

  const ISLAND = 'a1b2c3d4e5f6';
  const machineRepo = `/nodes/${ISLAND}/home/me/repo`;
  useNodesStore.getState().applyMarks(parseNodeMarks([{
    id: ISLAND, name: 'island', state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null,
    projects: [{ directory: machineRepo, path: '/home/me/repo', name: 'repo', identity: null, hubProjectDirectory: '/repo' }],
  }]) ?? []);
  const read = { idle: NOW - 2 * HOUR, viewed: NOW - HOUR };
  const movedTo = { nodeId: ISLAND, machine: 'island', sessionId: 'moved-copy', directory: '/home/me/repo', key: machineRepo, at: NOW };
  const hint = inWork({ work: { state: 'open', openedAt: 1, suggestDoneAt: NOW } });
  useGlobalSessionsStore.getState().applySnapshot([
    // A session moved to a machine stays here as a pointer; only its copy there is in work.
    session('moved-here', 'Pointer left behind', read, inWork({ movedTo })),
    { ...session('moved-copy', 'Moved on', read, inWork()), directory: machineRepo },
    session('asking', 'Fix relay reconnect'),
    session('rendering', 'Product preview', read, inWork()),
    session('finished', 'Usage stats', { idle: NOW - HOUR, viewed: 0 }, inWork()),
    session('done-a', 'Release notes', { idle: NOW - 2 * HOUR, viewed: NOW - 2 * HOUR }, hint),
    session('done-b', 'Tray icon states', { idle: NOW - 2 * HOUR, viewed: NOW - 2 * HOUR }, hint),
    session('quiet', 'Not in work', { idle: NOW - HOUR, viewed: 0 }),
  ], [], 'ready');
  const originalMedia = useBackgroundImagesStore.getState();
  useBackgroundImagesStore.setState({ sessionIds: new Set(['rendering']), videoSessionIds: new Set(['rendering']) });
  useGlobalBlockingRequestsStore.setState({
    bySession: new Map([['asking', { directory: '/repo', permissions: [], forms: [{ id: 'f', sessionID: 'asking', title: 'Which branch?', fields: [{ key: 'branch', type: 'string' }] }], pages: [] }]]),
  });
  const waitingPage = {
    receivedId: 'ra_plan', shareId: 'share', host: 'share.openchamber.dev', title: 'Migration plan',
    status: 'open' as const, kind: 'plan', opened: true, wantsAnswer: true, expiresAt: null, attemptsLeft: null,
    createdAt: NOW - 2 * HOUR, answer: null, via: 'account' as const,
    sender: { label: 'Alex', contact: 'confirmed' as const, safetyCode: '', previousSafetyCode: null, accountId: null, root: null },
  };
  const originalPages = useReceivedPagesStore.getState();
  useReceivedPagesStore.setState({ pages: [waitingPage], waitingForAnswer: [waitingPage] });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  cleanup = () => {
    act(() => root.unmount());
    globalThis.fetch = originalFetch;
    useBackgroundImagesStore.setState(originalMedia);
    useGlobalBlockingRequestsStore.setState({ bySession: new Map() });
    useReceivedPagesStore.setState(originalPages);
    useNodesStore.getState().resetForRuntimeSwitch();
  };

  await act(async () => root.render(
    <RuntimeAPIContext.Provider value={createWebAPIs()}>
      <I18nProvider>
        <TooltipProvider>
          <OverviewPage layout="page" onLeave={() => undefined} />
        </TooltipProvider>
      </I18nProvider>
    </RuntimeAPIContext.Provider>,
  ));

  const text = container.textContent ?? '';
  expect(text).toContain('3 need you');
  expect(text).toContain('2 look done');
  const videoRow = container.querySelector('[data-session-activity-indicator="video"]')?.closest('button');
  expect(videoRow?.textContent).toContain('Product preview');
  expect(videoRow?.textContent).toContain('Generating a video');
  // The question a session waits on is named under its title.
  expect(text).toContain('Which branch?');
  expect([...container.querySelectorAll('button')].filter((button) => button.textContent === 'Answer').length).toBe(1);
  expect(text.indexOf('Fix relay reconnect')).toBeLessThan(text.indexOf('Usage stats'));
  expect(text).toContain('asks a question');
  // An unread end wears the sidebar's unread mark instead of a word.
  expect(container.querySelectorAll('[data-session-activity-indicator="unread"]').length).toBe(1);
  expect(text).not.toContain('Not in work');
  expect(text).not.toContain('Pointer left behind');
  const copyRow = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Moved on'))?.parentElement;
  expect(copyRow?.textContent).toContain('island');
  const pageRow = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Migration plan'));
  expect(pageRow?.parentElement?.textContent).toContain('From Alex');
  expect(pageRow?.parentElement?.textContent).toContain('2h');
  const directory = useDirectoryStore.getState().currentDirectory;
  const contextPanels = useUIStore.getState().contextPanelByDirectory;
  await act(async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo' });
    pageRow!.click();
  });
  const pageTab = useUIStore.getState().contextPanelByDirectory['/repo']?.tabs.find((tab) => tab.mode === 'pages');
  expect([pageTab?.targetPath, pageTab?.label]).toEqual([waitingPage.receivedId, 'Migration plan']);
  await act(async () => {
    useDirectoryStore.setState({ currentDirectory: directory });
    useUIStore.setState({ contextPanelByDirectory: contextPanels });
  });
  await act(async () => useReceivedPagesStore.setState({
    pages: [{ ...waitingPage, answer: { summary: 'Approved', submittedAt: NOW } }],
    waitingForAnswer: [],
  }));
  expect(container.textContent).not.toContain('Migration plan');
  expect(container.textContent).toContain('2 need you');

  const markAll = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Mark all done');
  expect(markAll).toBeDefined();
  await act(async () => markAll!.click());
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog?.textContent).toContain('Mark 2 sessions done?');
  expect(dialog?.textContent).toContain('Release notes');
  expect(dialog?.textContent).toContain('Tray icon states');
});
