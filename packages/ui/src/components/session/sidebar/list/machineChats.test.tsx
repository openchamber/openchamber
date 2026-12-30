import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import type { Session } from '@/lib/opencode/model';
import type { SessionProjectListProps } from '../projects/SessionProjectScroller';

const browser = new Window({ url: 'http://localhost' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
  window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  localStorage: browser.localStorage, Element: browser.Element, HTMLElement: browser.HTMLElement,
  Node: browser.Node, Text: browser.Text, Document: browser.Document, DocumentFragment: browser.DocumentFragment,
  ShadowRoot: browser.ShadowRoot, MutationObserver: browser.MutationObserver, SVGElement: browser.SVGElement,
  ResizeObserver: browser.ResizeObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { value, configurable: true });
}
const originalFetch = globalThis.fetch;
const fakeFetch = async (input: RequestInfo | URL): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  if (url.pathname === '/api/config/settings') return new Response(null, { status: 204 });
  // The session list stays unread, so nothing but the test changes the sessions and the machines.
  if (url.pathname.includes('session')) return new Response(null, { status: 503 });
  return Response.json({ home: '/home', chatsRoot: '/managed/chats', directory: '/home', project: { directory: '/home' }, data: [], files: [], items: [] });
};
globalThis.fetch = fakeFetch;

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { RuntimeAPIProvider } = await import('@/contexts/RuntimeAPIProvider');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { createWebAPIs } = await import('../../../../../../web/src/api');
const { OpenCode } = await import('@opencode/client');
const { SyncProvider } = await import('@/sync/sync-context');
const { ensureChatsRootDirectory } = await import('@/lib/chatDirectories');
const { applyNodeMarks, parseNodeMarks, useNodesStore } = await import('@/lib/locations/nodes-store');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSessionDisplayStore } = await import('@/stores/useSessionDisplayStore');
const { withSessionPinned } = await import('@/lib/sessionPins');
const { SessionSidebar } = await import('@/components/session/SessionSidebar');
const { MobileSessionsSheet } = await import('@/apps/MobileSessionsSheet');

const STUDIO = 'a1b2c3d4e5f6';
const LAPTOP = 'b2c3d4e5f6a1';
const apis = createWebAPIs();
const sdk = OpenCode.make({ baseUrl: 'http://sidebar.test', fetch: () => new Promise<Response>(() => undefined) });
let root: ReturnType<typeof createRoot>;

const session = (id: string, directory: string): Session => ({
  id, directory, title: id, projectID: 'global', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});
const machine = (id: string, name: string, chatsRoots: string[], projects: { directory: string; path: string }[] = []) => (
  { id, name, state: 'complete', reach: 'online', hubName: 'desk', chatsRoots, projects }
);
const setSessions = (sessions: Session[]) => useGlobalSessionsStore.setState({
  activeSessions: sessions, archivedSessions: [], entityById: new Map(sessions.map((entry) => [entry.id, entry])), hasLoaded: true, status: 'ready',
});
const setDisplay = (state: Partial<ReturnType<typeof useSessionDisplayStore.getState>>) => act(async () => useSessionDisplayStore.setState(state));

const outline = ({ model }: SessionProjectListProps): React.ReactNode => model.rowModel.rows.map((row) => {
  const text = row.kind === 'caption' && row.computer ? `[${row.label}]`
    : row.kind === 'activity-header' ? row.label ?? row.activityKey
      : row.kind === 'session' ? `- ${row.node.session.id}` : null;
  return text ? <p key={row.key} data-outline>{text}</p> : null;
});
const listed = () => [...document.querySelectorAll('[data-outline]')].map((element) => element.textContent);
const phone = { searchQuery: '', searchScope: 'everything' as const, clearSearch: () => undefined, onSearchStatusChange: () => undefined, renderList: outline };
const render = (node: React.ReactNode) => act(async () => root.render(
  <RuntimeAPIProvider apis={apis}><ThemeSystemProvider><I18nProvider><SyncProvider sdk={sdk} directory="">{node}</SyncProvider></I18nProvider></ThemeSystemProvider></RuntimeAPIProvider>,
));

beforeEach(async () => {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await ensureChatsRootDirectory();
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  useSessionDisplayStore.setState(useSessionDisplayStore.getInitialState());
  useGlobalSessionsStore.setState(useGlobalSessionsStore.getInitialState());
  useProjectsStore.setState(useProjectsStore.getInitialState());
  useNodesStore.getState().resetForRuntimeSwitch();
});

afterAll(async () => {
  globalThis.fetch = originalFetch;
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('chats share one list until the sidebar is separated by machine, then each sits under its own computer', async () => {
  applyNodeMarks(parseNodeMarks([
    machine(STUDIO, 'studio', [`/nodes/${STUDIO}/srv/chats`]),
    machine(LAPTOP, 'laptop', [`/nodes/${LAPTOP}/srv/chats`]),
  ]));
  setSessions([session('here', '/managed/chats/day/here'), session('there', `/nodes/${STUDIO}/srv/chats/day/there`)]);
  await render(<SessionSidebar mobileVariant phone={phone} />);
  expect(listed().filter((line) => line === 'chats')).toHaveLength(1);
  expect(listed().filter((line) => line?.startsWith('-')).sort()).toEqual(['- here', '- there']);

  // The laptop has neither projects nor chats, so it gets no heading.
  await setDisplay({ splitByComputer: true });
  expect(listed()).toEqual(['[desk]', 'chats', '- here', 'workstreams', '[studio]', 'Chats', '- there']);

  // A pinned chat leaves Chats for its own computer's Pinned, and an emptied Chats goes with it.
  const [here, there] = useGlobalSessionsStore.getState().activeSessions;
  await act(async () => setSessions([here!, { ...there!, metadata: withSessionPinned({}, true, 1) }]));
  await setDisplay({ keepPinnedInPlace: false });
  expect(listed()).toEqual(['[desk]', 'chats', '- here', 'workstreams', '[studio]', 'Pinned', '- there']);
  // Hiding Chats leaves the pinned chat on its own computer.
  await setDisplay({ showChatsSection: false });
  expect(listed()).toEqual(['[desk]', 'workstreams', '[studio]', 'Pinned', '- there']);
  await act(async () => setSessions([here!, there!]));
  expect(listed()).toEqual(['workstreams']);
  await setDisplay({ showChatsSection: true, showOtherMachines: false });
  expect(listed()).toEqual(['chats', '- here', 'workstreams']);
});

test('an open phone drawer leaves the empty state when the chats roots of a machine arrive after its sessions', async () => {
  await setDisplay({ hiddenSections: ['workstreams'] });
  setSessions([session('there', `/nodes/${STUDIO}/srv/chats/day/there`)]);
  // The machine is already known, so only its chats roots change below.
  applyNodeMarks(parseNodeMarks([machine(STUDIO, 'studio', [])]));
  await render(<MobileSessionsSheet open onOpenChange={() => undefined} />);
  const isEmpty = () => document.body.textContent?.includes('Choose a folder with your code.') ?? false;
  expect(isEmpty()).toBe(false);
  await act(async () => useProjectsStore.setState({ hasServerSnapshot: true, serverSnapshotFailed: true }));
  expect(isEmpty()).toBe(false);
  await act(async () => useProjectsStore.setState({ serverSnapshotFailed: false }));
  expect(isEmpty()).toBe(true);

  const before = useGlobalSessionsStore.getState().activeSessions;
  await act(async () => applyNodeMarks(parseNodeMarks([machine(STUDIO, 'studio', [`/nodes/${STUDIO}/srv/chats`])])));
  expect(useGlobalSessionsStore.getState().activeSessions).toBe(before);
  expect(isEmpty()).toBe(false);

  await setDisplay({ showOtherMachines: false });
  expect(isEmpty()).toBe(true);
});

test('an open phone drawer keeps the workstreams section instead of the empty state with no projects or chats', async () => {
  await setDisplay({ hiddenSections: [] });
  await act(async () => useProjectsStore.setState({ hasServerSnapshot: true, serverSnapshotFailed: false }));
  await render(<MobileSessionsSheet open onOpenChange={() => undefined} />);
  expect(document.body.textContent?.includes('Choose a folder with your code.') ?? false).toBe(false);
});

test('the desktop sidebar offers the first project only once the server confirms there is none', async () => {
  const offers = () => document.body.textContent?.includes('Choose a folder with your code.') ?? false;
  const desktop = { ...phone, renderList: ({ model }: SessionProjectListProps): React.ReactNode => (
    model.rowModel.rows.map((row) => (row.kind === 'empty' ? <div key={row.key}>{model.emptyState}</div> : null))
  ) };
  await render(<SessionSidebar phone={desktop} />);
  for (const showChatsSection of [true, false]) {
    await setDisplay({ showChatsSection });
    await act(async () => useProjectsStore.setState({ projects: [], hasServerSnapshot: false, serverSnapshotFailed: false }));
    expect(offers()).toBe(false);
    await act(async () => useProjectsStore.setState({ serverSnapshotFailed: true }));
    expect(offers()).toBe(false);
    await act(async () => useProjectsStore.setState({ hasServerSnapshot: true, serverSnapshotFailed: false }));
    expect(offers()).toBe(true);
  }
});
