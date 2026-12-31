import { afterAll, afterEach, beforeEach, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import type { InstalledGuest } from '@/lib/guests/types';
import type { Session } from '@/lib/opencode/model';

// The panel window is the app page opened with `?contextWindow=<owner id>`.
const browser = new Window({ url: 'http://localhost/?contextWindow=owner-window-1234' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
  window: browser, document: browser.document, navigator: browser.navigator, location: browser.location,
  localStorage: browser.localStorage, Event: browser.Event, CustomEvent: browser.CustomEvent, Element: browser.Element, HTMLElement: browser.HTMLElement,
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
const requested: string[] = [];
// SAFETY: the palette and its stores only call fetch(url); the mock answers that call and needs no `preconnect`.
globalThis.fetch = (async (input) => {
  const url = new URL(String(input), 'http://localhost');
  if (url.pathname === '/api/config/settings') return Response.json({ projects: [{ id: 'repo', path: '/repo' }] });
  requested.push(url.pathname);
  return Response.json({
    home: '/home', chatsRoot: '/managed/chats', directory: url.searchParams.get('directory') ?? '/repo',
    project: { directory: '/repo' }, data: [], files: [], hits: [], archives: [], actions: [],
    trusted: false, fingerprint: 'untrusted', items: [],
  });
}) as typeof fetch;
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { RuntimeAPIProvider } = await import('@/contexts/RuntimeAPIProvider');
const { createWebAPIs } = await import('../../../browser/src/api');
const { CommandPalette } = await import('./CommandPalette');
const { SyncProvider } = await import('@/sync/sync-context');
const { OpenCode } = await import('@opencode/client');
const { settleOpenCodeTrust } = await import('@/lib/opencodeTrust');
const { useUIStore } = await import('@/stores/useUIStore');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useGuestsStore } = await import('@/lib/guests/store');
const { useFileSearchStore } = await import('@/stores/useFileSearchStore');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useContextWindowStore } = await import('@/lib/contextWindow/store');
const originalUI = useUIStore.getState();
const originalProjects = useProjectsStore.getState();
const originalSessionUI = useSessionUIStore.getState();
const originalGuests = useGuestsStore.getState();
const originalSessions = useGlobalSessionsStore.getState();
const originalFileSearch = useFileSearchStore.getState();
const originalContextWindow = useContextWindowStore.getState();
const webAPIs = createWebAPIs();
const apis = { ...webAPIs, files: { ...webAPIs.files, statFile: async (path: string) => ({ path, isFile: true, size: 12 }), readFile: async (path: string) => ({ path, content: 'hello\n' }) } };
const sdk = OpenCode.make({ baseUrl: 'http://palette.test', fetch: () => new Promise<Response>(() => undefined) });
let root: ReturnType<typeof createRoot>;

const session: Session = {
  id: 'release', directory: '/repo', title: 'Release settings notes', projectID: 'repo', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
};
const tasks: InstalledGuest = {
  id: 'tasks-demo',
  name: 'Task Board',
  icon: 'task',
  entry: 'panel/index.html',
  capabilities: { requested: [], granted: [] },
  commands: [{ name: 'task', description: 'Attach a task by id' }, { name: 'summary' }],
  actions: [
    { id: 'summarize', label: 'Summarize session', icon: 'chat-history', where: 'session' },
    { id: 'create-task', label: 'Create task from message', icon: 'add-circle', where: 'message' },
  ],
};

const render = async () => {
  await act(async () => root.render(<RuntimeAPIProvider apis={apis}><I18nProvider><SyncProvider sdk={sdk} directory="/repo"><CommandPalette /></SyncProvider></I18nProvider></RuntimeAPIProvider>));
};
const search = async (query: string) => {
  const input = browser.document.querySelector('input');
  if (!input) throw new Error('Command palette input missing');
  const setValue = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
  if (!setValue) throw new Error('Input value setter missing');
  await act(async () => {
    setValue.call(input, query);
    input.dispatchEvent(new browser.Event('input', { bubbles: true }));
    input.dispatchEvent(new browser.Event('change', { bubbles: true }));
  });
};
const runSearch = async (query: string) => {
  await search(query);
  await act(async () => { jest.advanceTimersByTime(200); });
};
const items = () => [...document.querySelectorAll('[cmdk-item]')].map((node) => node.getAttribute('data-value') ?? '');

beforeEach(() => {
  jest.useFakeTimers();
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  useUIStore.setState({ isCommandPaletteOpen: true, messageSearchEnabled: true });
  useProjectsStore.setState({ projects: [{ id: 'repo', path: '/repo' }] });
  useSessionUIStore.setState({ availableWorktreesByProject: new Map(), currentSessionId: null });
  requested.length = 0;
  useGuestsStore.setState({ status: 'ready', guests: [tasks], runtimeKey: 'test' });
  useGlobalSessionsStore.setState({ archivedSessions: [], activeSessions: [session] });
  useContextWindowStore.setState({ followedDirectory: '/repo' });
  useFileSearchStore.setState({
    searchFiles: async () => [{ path: '/repo/src/settings.ts', name: 'settings.ts', relativePath: 'src/settings.ts' }],
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  await settleOpenCodeTrust('skip');
  useUIStore.setState(originalUI, true);
  useProjectsStore.setState(originalProjects, true);
  useSessionUIStore.setState(originalSessionUI, true);
  useGuestsStore.setState(originalGuests, true);
  useGlobalSessionsStore.setState(originalSessions, true);
  useFileSearchStore.setState(originalFileSearch, true);
  useContextWindowStore.setState(originalContextWindow, true);
  document.body.replaceChildren();
});
afterAll(async () => {
  globalThis.fetch = originalFetch;
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('the panel window lists files and only the commands that open there', async () => {
  await render();
  expect(items().sort()).toEqual(['context-usage', 'toggle-terminal']);
  expect(document.querySelector('input[cmdk-input]')?.getAttribute('placeholder')).toBe('Search files...');

  // Settings pages, sessions, projects, messages and extension commands need the main window.
  for (const query of ['settings', 'release', 'repo', '/task']) {
    await runSearch(query);
    expect(items().filter((id) => !id.startsWith('file:'))).toEqual([]);
  }
  await runSearch('notes');
  expect(items()).toContain('open-notes');
  expect(requested.filter((path) => path.includes('search'))).toEqual([]);
});

test('picking a file opens it in the panel window', async () => {
  await render();
  await runSearch('settings');
  const item = browser.document.querySelector('[cmdk-item][data-value="file:/repo/src/settings.ts"]');
  if (!item) throw new Error('File row missing');
  await act(async () => item.dispatchEvent(new browser.MouseEvent('click', { bubbles: true })));

  const { contextPanelByDirectory, isCommandPaletteOpen } = useUIStore.getState();
  expect(contextPanelByDirectory['/repo']?.tabs.map((tab) => [tab.mode, tab.targetPath])).toEqual([['file', '/repo/src/settings.ts']]);
  expect(isCommandPaletteOpen).toBe(false);
});
