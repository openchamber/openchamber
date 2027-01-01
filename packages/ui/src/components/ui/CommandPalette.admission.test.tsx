import { afterAll, afterEach, beforeEach, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import type { Session } from '@/lib/opencode/model';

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
// The request for hits of every conversation; the one for the archive alone is kept apart.
const messageSearchRequests: string[] = [];
const archivedMessageSearchRequests: string[] = [];
let respondToMessageSearch: (url: URL) => Promise<Response> = async () => Response.json({ status: 'ok', hits: [], next: null, index: null });
const fakeFetch = async (input: RequestInfo | URL): Promise<Response> => {
  const url = new URL(String(input), 'http://localhost');
  if (url.pathname === '/api/openchamber/message-search') {
    (url.searchParams.get('lifecycle') === 'archived' ? archivedMessageSearchRequests : messageSearchRequests).push(url.toString());
    return respondToMessageSearch(url);
  }
  // A settings save's answer can land mid-test, and the client applies it to the stores; a 204 applies nothing.
  if (url.pathname === '/api/config/settings') return new Response(null, { status: 204 });
  return Response.json({
    home: '/home', chatsRoot: '/managed/chats', directory: url.searchParams.get('directory') ?? '/allowed',
    project: { directory: '/allowed' }, data: [], files: [], hits: [], archives: [], actions: [],
    trusted: false, fingerprint: 'untrusted', items: [],
  });
};
globalThis.fetch = fakeFetch;
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { RuntimeAPIProvider } = await import('@/contexts/RuntimeAPIProvider');
const { createWebAPIs } = await import('../../../../web/src/api');
const { CommandPalette } = await import('./CommandPalette');
const { SyncProvider } = await import('@/sync/sync-context');
const { OpenCode } = await import('@opencode/client');
const { settleOpenCodeTrust } = await import('@/lib/opencodeTrust');
const { useUIStore } = await import('@/stores/useUIStore');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { hideSessionsUntilSettled } = await import('@/sync/session-optimistic-edits');
const { ensureHomeDirectoryResolved } = await import('@/stores/useDirectoryStore');
const { updateDesktopSettings } = await import('@/lib/persistence');
const originalUI = useUIStore.getState();
const originalProjects = useProjectsStore.getState();
const originalSessions = useGlobalSessionsStore.getState();
const originalSessionUI = useSessionUIStore.getState();
const apis = createWebAPIs();
const sdk = OpenCode.make({ baseUrl: 'http://palette.test', fetch: () => new Promise<Response>(() => undefined) });
let root: ReturnType<typeof createRoot>;
const session = (id: string, directory: string, title: string): Session => ({
  id, directory, title, projectID: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

beforeEach(() => {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  useUIStore.setState({ isCommandPaletteOpen: true, messageSearchEnabled: false });
  messageSearchRequests.length = 0;
  archivedMessageSearchRequests.length = 0;
  respondToMessageSearch = async () => Response.json({ status: 'ok', hits: [], next: null, index: null });
  useProjectsStore.setState({ projects: [{ id: 'allowed', path: '/allowed' }] });
  useSessionUIStore.setState({ availableWorktreesByProject: new Map() });
  useGlobalSessionsStore.setState({ archivedSessions: [], activeSessions: [
    session('allowed', '/allowed', 'Allowed conversation'),
    session('declined', '/declined', 'Declined conversation'),
  ] });
});

const renderPalette = async () => {
  await act(async () => root.render(<RuntimeAPIProvider apis={apis}><I18nProvider><SyncProvider sdk={sdk} directory="/allowed"><CommandPalette /></SyncProvider></I18nProvider></RuntimeAPIProvider>));
  await act(async () => {
    await ensureHomeDirectoryResolved();
    await updateDesktopSettings({});
  });
};
const paletteInput = () => {
  const input = browser.document.querySelector('input');
  if (!input) throw new Error('Command palette input missing');
  return input;
};
const editQuery = async (value: string) => {
  const input = paletteInput();
  const setter = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
  if (!setter) throw new Error('Input value setter missing');
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new browser.Event('input', { bubbles: true }));
  });
};
/** Lets the query's 200 ms debounce pass after a change, then lets the answer it asked for arrive. */
const passDebounce = async (change: () => Promise<void>) => {
  jest.useFakeTimers();
  try {
    // The change commits first; its debounce effect starts the timer.
    await change();
    await act(async () => { jest.advanceTimersByTime(240); });
  } finally {
    jest.useRealTimers();
  }
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};
const typeQuery = (value: string) => passDebounce(() => editQuery(value));
const contentHit = (sessionId: string, snippet: string, directory = '/allowed') => ({
  id: `message-${sessionId}`, sessionId, role: 'user', createdAt: 1,
  sessionTitle: `Content ${sessionId}`, directory, snippet,
});
const hitRows = () => [...document.querySelectorAll('[cmdk-item]')].filter((row) => row.getAttribute('data-value')?.startsWith('message:user:'));
const statusText = () => [...document.querySelectorAll('[role="status"]')].map((status) => status.textContent).join(' ');
afterEach(async () => {
  await act(async () => root.unmount());
  await settleOpenCodeTrust('skip');
  useUIStore.setState(originalUI, true);
  useProjectsStore.setState(originalProjects, true);
  useGlobalSessionsStore.setState(originalSessions, true);
  useSessionUIStore.setState(originalSessionUI, true);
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

test('recent sessions and name search exclude declined folders and react to admission', async () => {
  await act(async () => root.render(<RuntimeAPIProvider apis={apis}><I18nProvider><SyncProvider sdk={sdk} directory="/allowed"><CommandPalette /></SyncProvider></I18nProvider></RuntimeAPIProvider>));
  await act(async () => {
    // Settle the startup echo before simulating a new server-confirmed project.
    await ensureHomeDirectoryResolved();
    await updateDesktopSettings({});
  });
  expect(document.body.textContent).toContain('Allowed conversation');
  expect(document.body.textContent).not.toContain('Declined conversation');
  const input = browser.document.querySelector('input');
  if (!input) throw new Error('Command palette input missing');
  const setValue = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
  if (!setValue) throw new Error('Input value setter missing');
  await act(async () => {
    setValue.call(input, 'Declined');
    input.dispatchEvent(new browser.Event('input', { bubbles: true }));
    input.dispatchEvent(new browser.Event('change', { bubbles: true }));
  });
  expect(document.body.textContent).not.toContain('Allowed conversation');
  expect(document.body.textContent).not.toContain('Declined conversation');
  await act(async () => useProjectsStore.setState({ projects: [
    { id: 'allowed', path: '/allowed' }, { id: 'declined', path: '/declined' },
  ] }));
  expect(document.body.textContent).toContain('Declined conversation');
  expect(useGlobalSessionsStore.getState().activeSessions).toHaveLength(2);
});

const sessionRowTitles = () => [...document.querySelectorAll('[cmdk-item]')]
  .filter((row) => row.getAttribute('data-value')?.startsWith('session:'))
  .map((row) => row.textContent ?? '');
const groupHeadings = () => [...document.querySelectorAll('[cmdk-group-heading]')].map((heading) => heading.textContent ?? '');
const lastRequest = () => new URL(messageSearchRequests.at(-1)!);
const groups = () => [...document.querySelectorAll('[cmdk-group-heading]')].map((heading) => heading.textContent ?? '');
const item = (value: string) => document.querySelector<HTMLElement>(`[cmdk-item][data-value="${value}"]`);

test('archived sessions matching by title form their own group after the active ones, with no setting', async () => {
  await renderPalette();
  await act(async () => useGlobalSessionsStore.setState({
    activeSessions: [session('active', '/allowed', 'Release notes draft')],
    archivedSessions: [
      session('archived', '/allowed', 'Release notes archive'),
      session('archived-declined', '/declined', 'Release notes elsewhere'),
    ],
  }));
  expect(document.body.textContent).not.toContain('Release notes archive');
  await editQuery('release notes');
  const headings = groupHeadings();
  expect(headings.indexOf('Sessions')).toBeGreaterThanOrEqual(0);
  expect(headings.indexOf('Archived')).toBe(headings.indexOf('Sessions') + 1);
  const rows = [...document.querySelectorAll('[cmdk-item]')].map((row) => row.getAttribute('data-value'));
  expect(rows.indexOf('session:active')).toBeLessThan(rows.indexOf('session:archived'));
  expect(rows).not.toContain('session:archived-declined');

  await act(async () => {
    useProjectsStore.setState({ projects: [{ id: 'allowed', path: '/allowed', label: 'Workspace' }] });
    useGlobalSessionsStore.setState({
      activeSessions: [session('ses_first', '/allowed', 'First'), session('ses_second', '/allowed', 'Second')],
      archivedSessions: [
        { ...session('ses_old', '/allowed', 'Release old'), time: { created: 1, updated: 90, archived: 100 } },
        { ...session('ses_new', '/allowed', 'Release new'), time: { created: 1, updated: 10, archived: 200 } },
      ],
    });
  });
  await editQuery('release');
  expect(sessionRowTitles()).toEqual(['Release newWorkspace', 'Release oldWorkspace']);
  await editQuery('workspace');
  expect(sessionRowTitles()).toHaveLength(2);
  expect(item('session:ses_new')).toBeNull();
  await editQuery('SES_NEW');
  expect(sessionRowTitles()).toEqual(['Release newWorkspace']);
  await editQuery('ses_ne');
  expect(sessionRowTitles()).toEqual([]);
  await editQuery('feature');
  expect(sessionRowTitles()).toEqual([]);
  await act(async () => useSessionUIStore.setState({ worktreeMetadata: new Map([
    ['ses_second', { path: '/allowed', projectDirectory: '/allowed', branch: 'feature', label: 'Task' }],
  ]) }));
  expect(sessionRowTitles()).toEqual(['SecondWorkspacefeature']);
});

test('a session waiting on its delete is offered by neither name nor message search until it is kept', async () => {
  await renderPalette();
  await act(async () => {
    useUIStore.setState({ messageSearchEnabled: true });
    useGlobalSessionsStore.setState({
      activeSessions: [session('going', '/allowed', 'Release draft'), session('staying', '/allowed', 'Release plan')],
      archivedSessions: [session('going-archived', '/allowed', 'Release archive')],
    });
  });
  respondToMessageSearch = async (url) => Response.json({
    status: 'ok', next: null, index: null,
    hits: url.searchParams.get('lifecycle') === 'archived' ? [] : [contentHit('going', 'release going'), contentHit('staying', 'release staying')],
  });
  await typeQuery('release');
  const offered = () => [...document.querySelectorAll('[cmdk-item]')]
    .map((row) => row.getAttribute('data-value') ?? '')
    .filter((value) => value.startsWith('session:') || value.startsWith('message:user:')).sort();
  const all = offered();
  expect(all).toHaveLength(5);

  let release = () => {};
  await act(async () => { release = hideSessionsUntilSettled(['going', 'going-archived']); });
  expect(offered()).toEqual(all.filter((value) => value.includes('staying')));
  await act(async () => release());
  expect(offered()).toEqual(all);
});

test('opening an archived session selects it and leaves it archived', async () => {
  await renderPalette();
  await act(async () => useGlobalSessionsStore.setState({ activeSessions: [], archivedSessions: [session('archived', '/allowed', 'Shelved conversation')] }));
  await editQuery('shelved');
  expect(groupHeadings()).toContain('Archived');
  await act(async () => item('session:archived')?.click());
  expect(useSessionUIStore.getState().currentSessionId).toBe('archived');
  expect(useGlobalSessionsStore.getState().archivedSessions.map((entry) => entry.id)).toEqual(['archived']);
  expect(useGlobalSessionsStore.getState().activeSessions).toEqual([]);
});

test('text that looks like a filter flag is searched as plain text', async () => {
  await renderPalette();
  await act(async () => {
    useUIStore.setState({ messageSearchEnabled: true });
    useGlobalSessionsStore.setState({ archivedSessions: [], activeSessions: [session('flags', '/allowed', 'Parse in:archived flags')] });
  });
  await typeQuery('in:archived project:missing');
  expect(paletteInput().value).toBe('in:archived project:missing');
  expect(document.querySelector('[data-search-filter-chip]')).toBeNull();
  expect(messageSearchRequests).toHaveLength(1);
  expect(lastRequest().searchParams.get('q')).toBe('in:archived project:missing');
  expect(lastRequest().searchParams.get('lifecycle')).toBe('all');
  expect(lastRequest().searchParams.getAll('directory')).toEqual([]);
  await editQuery('in:archived');
  expect(sessionRowTitles().join(' ')).toContain('Parse in:archived flags');
});

test('the palette is an input and a list: no tabs, no filters, and Tab and Alt+ArrowDown are left alone', async () => {
  await renderPalette();
  expect(document.querySelector('[role="tab"]')).toBeNull();
  expect(document.querySelector('[data-palette-filters-trigger]')).toBeNull();
  const input = paletteInput();
  for (const init of [{ key: 'Tab' }, { key: 'Tab', shiftKey: true }, { key: 'ArrowDown', altKey: true }]) {
    const event = new browser.KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
    await act(async () => input.dispatchEvent(event));
    if (init.key === 'Tab') expect(event.defaultPrevented).toBe(false);
  }
  expect(document.querySelector('[role="tab"]')).toBeNull();
  expect(input.getAttribute('placeholder')).not.toBe('Search messages…');
});

test('Show all drills into the message hits of the same query, and Escape, Backspace or Back return', async () => {
  respondToMessageSearch = async (url) => Response.json({ status: 'ok', hits: url.searchParams.has('before')
    ? [contentHit('page-two', 'second page excerpt')]
    : [contentHit('allowed', 'first page excerpt')],
  next: url.searchParams.has('before') ? null : 'page-cursor', index: null });
  await renderPalette();
  await act(async () => useUIStore.setState({ messageSearchEnabled: true }));
  await typeQuery('needle');
  expect(lastRequest().searchParams.get('limit')).toBe('3');
  expect(groupHeadings()).toContain('Messages');
  expect(item('message:load-more')).toBeNull();

  const drillIn = async () => {
    await act(async () => item('message:show-all')?.click());
    await act(async () => { await Promise.resolve(); });
    expect(paletteInput().getAttribute('placeholder')).toBe('Search messages…');
    expect(paletteInput().value).toBe('needle');
    expect(groupHeadings()).toEqual([]);
    expect(lastRequest().searchParams.get('limit')).toBe('30');
  };
  const expectFullList = () => {
    expect(paletteInput().getAttribute('placeholder')).not.toBe('Search messages…');
    expect(document.querySelector('[data-palette-messages-back]')).toBeNull();
    expect(useUIStore.getState().isCommandPaletteOpen).toBe(true);
  };

  await drillIn();
  await act(async () => item('message:load-more')?.click());
  expect(lastRequest().searchParams.get('before')).toBe('page-cursor');
  expect(lastRequest().searchParams.get('lifecycle')).toBe('all');
  expect(document.body.textContent).toContain('second page excerpt');
  await act(async () => paletteInput().dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  expectFullList();
  expect(paletteInput().value).toBe('needle');
  expect(groupHeadings()).toContain('Messages');

  await drillIn();
  await act(async () => document.querySelector<HTMLElement>('[data-palette-messages-back]')?.click());
  expectFullList();

  await drillIn();
  // Backspace edits a query that has text; on an empty input it leaves the view.
  const editing = new browser.KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
  await act(async () => paletteInput().dispatchEvent(editing));
  expect(editing.defaultPrevented).toBe(false);
  expect(paletteInput().getAttribute('placeholder')).toBe('Search messages…');
  await editQuery('');
  await act(async () => paletteInput().dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })));
  expectFullList();
});

test('message hits from archived sessions are listed, and a server without lifecycle fields reads as active', async () => {
  respondToMessageSearch = async () => Response.json({ status: 'ok', hits: [
    contentHit('active', 'authoritative active excerpt'),
    contentHit('archived', 'legacy archived excerpt'),
    contentHit('unknown', 'unknown lifecycle excerpt'),
  ], next: null, index: null });
  await renderPalette();
  await act(async () => {
    useUIStore.setState({ messageSearchEnabled: true });
    useGlobalSessionsStore.setState({ activeSessions: [session('active', '/allowed', 'Active title')], archivedSessions: [session('archived', '/allowed', 'Archive title')] });
  });
  await typeQuery('needle');
  expect(lastRequest().searchParams.get('lifecycle')).toBe('all');
  const rows = hitRows().map((row) => row.textContent ?? '');
  expect(rows).toHaveLength(3);
  expect(rows.find((row) => row.includes('legacy archived excerpt'))).toContain('Archived');
  expect(rows.find((row) => row.includes('authoritative active excerpt'))).not.toContain('Archived');
  expect(rows.find((row) => row.includes('unknown lifecycle excerpt'))).not.toContain('Archived');
});

test('archived message hits are listed at once under the others, and page on their own in Show all', async () => {
  const archivedHit = (id: string, snippet: string) => ({ ...contentHit(id, snippet), archived: true });
  respondToMessageSearch = async (url) => Response.json(url.searchParams.get('lifecycle') === 'archived'
    ? { status: 'ok', hits: [url.searchParams.has('before') ? archivedHit('older', 'older archived excerpt') : archivedHit('old', 'old archived excerpt')], next: url.searchParams.has('before') ? null : 'archived-cursor', index: null }
    // The newest hits hold an archived one too: it is listed once.
    : { status: 'ok', hits: [contentHit('active', 'active excerpt'), archivedHit('old', 'old archived excerpt')], next: null, index: null });
  await renderPalette();
  await act(async () => useUIStore.setState({ messageSearchEnabled: true }));
  await typeQuery('needle');
  expect(hitRows().map((row) => row.textContent ?? '').filter((row) => row.includes('old archived excerpt'))).toHaveLength(1);

  respondToMessageSearch = async (url) => Response.json(url.searchParams.get('lifecycle') === 'archived'
    ? { status: 'ok', hits: [url.searchParams.has('before') ? archivedHit('older', 'older archived excerpt') : archivedHit('old', 'old archived excerpt')], next: url.searchParams.has('before') ? null : 'archived-cursor', index: null }
    : { status: 'ok', hits: [contentHit('active', 'active excerpt')], next: null, index: null });
  await typeQuery('needles');
  const rows = hitRows().map((row) => row.textContent ?? '');
  expect(rows).toHaveLength(2);
  expect(rows[1]).toContain('old archived excerpt');
  expect(rows[1]).toContain('Archived');

  await act(async () => item('message:show-all')?.click());
  await act(async () => { await Promise.resolve(); });
  expect(groupHeadings()).toEqual(['Archived']);
  await act(async () => item('message:load-more-archived')?.click());
  expect(new URL(archivedMessageSearchRequests.at(-1)!).searchParams.get('before')).toBe('archived-cursor');
  expect(document.body.textContent).toContain('older archived excerpt');
  expect(item('message:load-more-archived')).toBeNull();
});

test('message hits follow folder admission: a worktree outside the project tree is listed, an unregistered folder is not', async () => {
  respondToMessageSearch = async () => Response.json({ status: 'ok', hits: [
    contentHit('task-session', 'worktree excerpt', '/external/task'),
    contentHit('other', 'unregistered excerpt', '/other'),
  ], next: null, index: null });
  await renderPalette();
  await act(async () => {
    useUIStore.setState({ messageSearchEnabled: true });
    useProjectsStore.setState({ projects: [{ id: 'allowed', path: '/allowed', label: 'OwningProject' }] });
    useSessionUIStore.setState({ availableWorktreesByProject: new Map([
      ['/allowed', [{ path: '/external/task', projectDirectory: '/allowed', branch: 'task', label: 'Task' }]],
    ]) });
  });
  await typeQuery('needle');
  expect(document.body.textContent).not.toContain('unregistered excerpt');
  expect(hitRows().find((row) => row.textContent?.includes('worktree excerpt'))?.textContent).toContain('OwningProject');
  await act(async () => useProjectsStore.setState({ projects: [{ id: 'allowed', path: '/allowed', label: 'OwningProject' }, { id: 'other', path: '/other' }] }));
  expect(document.body.textContent).toContain('unregistered excerpt');
});

test('with message search off the palette says nothing about messages', async () => {
  await renderPalette();
  await act(async () => useUIStore.setState({ messageSearchEnabled: false }));
  await typeQuery('unmatchedneedle');
  expect(messageSearchRequests).toEqual([]);
  expect(groupHeadings()).not.toContain('Messages');
  expect(document.body.textContent).not.toContain('Message search is off');
  expect(document.body.textContent).toContain('No results found.');
});

for (const [state, expectedStatus] of [
  ['error', "Couldn't search messages."],
  ['indexing', 'Still indexing older conversations: 12,345 of 60,362.'],
] as const) {
test(`the full list shows the ${state} message status without definitive emptiness`, async () => {
  respondToMessageSearch = async () => state === 'error'
    ? new Response('failed', { status: 500 })
    : Response.json({ status: 'ok', hits: [], next: null, index: {
      backfill: { state: 'running', total: 60_362, done: 12_345 }, sessions: 12_345, messages: 60_362,
    } });
  await renderPalette();
  await act(async () => useUIStore.setState({ messageSearchEnabled: true }));
  await typeQuery('unmatchedneedle');
  expect(statusText()).toContain(expectedStatus);
  expect(statusText()).not.toContain('No conversations match');
  expect(messageSearchRequests).toHaveLength(1);
  expect(document.body.textContent).not.toContain('No results found.');
});
}

test('a finished search with no message hits adds no Messages group, and a closed palette starts no requests', async () => {
  await renderPalette();
  await act(async () => useUIStore.setState({ messageSearchEnabled: true }));
  await typeQuery('unmatchedneedle');
  expect(messageSearchRequests).toHaveLength(1);
  expect(groupHeadings()).not.toContain('Messages');
  expect(document.body.textContent).toContain('No results found.');
  await act(async () => useUIStore.setState({ isCommandPaletteOpen: false }));
  await passDebounce(async () => { await act(async () => useUIStore.setState({ showReasoningTraces: !useUIStore.getState().showReasoningTraces })); });
  expect(messageSearchRequests).toHaveLength(1);
});

test('a session named what you typed ranks above a weaker project match, and a folder-only session below commands', async () => {
  await renderPalette();
  await act(async () => useGlobalSessionsStore.setState({ archivedSessions: [], activeSessions: [session('named', '/allowed', 'Allowed')] }));
  await editQuery('allowed');
  let headings = groupHeadings();
  expect(headings.indexOf('Projects')).toBeGreaterThanOrEqual(0);
  expect(headings.indexOf('Sessions')).toBeGreaterThanOrEqual(0);
  expect(headings.indexOf('Sessions')).toBeLessThan(headings.indexOf('Projects'));

  await act(async () => {
    useProjectsStore.setState({ projects: [{ id: 'allowed', path: '/allowed', label: 'Terminal tools' }] });
    useGlobalSessionsStore.setState({ archivedSessions: [], activeSessions: [session('plain', '/allowed', 'Plain')] });
  });
  await editQuery('terminal');
  headings = groupHeadings();
  expect(sessionRowTitles().join(' ')).toContain('Plain');
  expect(headings.indexOf('Commands')).toBeGreaterThanOrEqual(0);
  expect(headings.indexOf('Commands')).toBeLessThan(headings.indexOf('Sessions'));
});

test('among titles that hold the word, the most recently changed session lists first', async () => {
  await renderPalette();
  await act(async () => useGlobalSessionsStore.setState({
    activeSessions: [
      { ...session('old-exact', '/allowed', 'Agent'), time: { created: 1, updated: 10 } },
      { ...session('new-inside', '/allowed', 'Review agent tool'), time: { created: 1, updated: 90 } },
    ],
    archivedSessions: [],
  }));
  await editQuery('agent');
  const rows = [...document.querySelectorAll('[cmdk-item]')].map((row) => row.getAttribute('data-value'));
  expect(rows.indexOf('session:new-inside')).toBeGreaterThanOrEqual(0);
  expect(rows.indexOf('session:new-inside')).toBeLessThan(rows.indexOf('session:old-exact'));
});

const directoryEntries = {
  '/allowed': [
    { name: 'src', path: '/allowed/src', isDirectory: true },
    { name: 'My Docs', path: '/allowed/My Docs', isDirectory: true },
    { name: 'readme.md', path: '/allowed/readme.md', isDirectory: false },
  ],
  '/allowed/src': [
    { name: 'retry.ts', path: '/allowed/src/retry.ts', isDirectory: false },
    { name: 'app.ts', path: '/allowed/src/app.ts', isDirectory: false },
  ],
  '/allowed/My Docs': [
    { name: 'guide.md', path: '/allowed/My Docs/guide.md', isDirectory: false },
  ],
} satisfies Record<string, Array<{ name: string; path: string; isDirectory: boolean }>>;
const listedPaths: string[] = [];
const filesystemApis = {
  ...apis,
  files: {
    ...apis.files,
    listDirectory: async (path: string) => {
      listedPaths.push(path);
      const entries = new Map<string, Array<{ name: string; path: string; isDirectory: boolean }>>(Object.entries(directoryEntries)).get(path);
      if (!entries) throw new Error('not found');
      return { directory: path, entries };
    },
  },
};

test('a path-shaped query lists the directory, narrows by prefix and opens a file', async () => {
  listedPaths.length = 0;
  await act(async () => root.render(<RuntimeAPIProvider apis={filesystemApis}><I18nProvider><SyncProvider sdk={sdk} directory="/allowed"><CommandPalette /></SyncProvider></I18nProvider></RuntimeAPIProvider>));
  await act(async () => {
    await ensureHomeDirectoryResolved();
    await updateDesktopSettings({});
  });
  useProjectsStore.setState({ activeProjectId: 'allowed', projects: [{ id: 'allowed', path: '/allowed' }] });

  await typeQuery('./');
  expect(listedPaths).toContain('/allowed');
  expect(groups()).toEqual(['Files']);
  expect([...document.querySelectorAll('[cmdk-item]')].map((row) => row.getAttribute('data-value'))).toEqual([
    'filesystem:/allowed/My Docs',
    'filesystem:/allowed/src',
    'filesystem:/allowed/readme.md',
  ]);

  await typeQuery('./sr');
  expect([...document.querySelectorAll('[cmdk-item]')].map((row) => row.getAttribute('data-value'))).toEqual([
    'filesystem:/allowed/src',
  ]);

  await typeQuery('./src/rt');
  expect(item('filesystem:/allowed/src/retry.ts')).not.toBeNull();

  await typeQuery('./src/retry');
  const row = browser.document.querySelector('[cmdk-item][data-value="filesystem:/allowed/src/retry.ts"]');
  if (!row) throw new Error('Retry row missing');
  await act(async () => row.dispatchEvent(new browser.MouseEvent('click', { bubbles: true })));

  const { contextPanelByDirectory, isCommandPaletteOpen } = useUIStore.getState();
  expect(contextPanelByDirectory['/allowed']?.tabs.map((tab) => [tab.mode, tab.targetPath])).toEqual([['file', '/allowed/src/retry.ts']]);
  expect(isCommandPaletteOpen).toBe(false);
});

test('entering a listed directory replaces the query with its path', async () => {
  await act(async () => root.render(<RuntimeAPIProvider apis={filesystemApis}><I18nProvider><SyncProvider sdk={sdk} directory="/allowed"><CommandPalette /></SyncProvider></I18nProvider></RuntimeAPIProvider>));
  await act(async () => {
    await ensureHomeDirectoryResolved();
    await updateDesktopSettings({});
  });
  useProjectsStore.setState({ activeProjectId: 'allowed', projects: [{ id: 'allowed', path: '/allowed' }] });
  await typeQuery('./');
  const directoryRow = browser.document.querySelector('[cmdk-item][data-value="filesystem:/allowed/src"]');
  if (!directoryRow) throw new Error('Directory row missing');
  await act(async () => directoryRow.dispatchEvent(new browser.MouseEvent('click', { bubbles: true })));
  const input = browser.document.querySelector('input');
  expect(input?.getAttribute('value') ?? input?.value).toBe('./src/');
});

test('a slash command name stays a command query and a spaced directory path still opens', async () => {
  await act(async () => root.render(<RuntimeAPIProvider apis={filesystemApis}><I18nProvider><SyncProvider sdk={sdk} directory="/allowed"><CommandPalette /></SyncProvider></I18nProvider></RuntimeAPIProvider>));
  await act(async () => {
    await ensureHomeDirectoryResolved();
    await updateDesktopSettings({});
  });
  useProjectsStore.setState({ activeProjectId: 'allowed', projects: [{ id: 'allowed', path: '/allowed' }] });

  await typeQuery('/allowed/src');
  expect(item('filesystem:/allowed/src')).not.toBeNull();
  await typeQuery('/allowed/My Docs/');
  expect(item('filesystem:/allowed/My Docs/guide.md')).not.toBeNull();
  await typeQuery('/task');
  expect(document.body.textContent).not.toContain('Retry');
});

test('a path-shaped query keeps sessions and message search alongside the path results', async () => {
  useUIStore.setState({ messageSearchEnabled: true });
  messageSearchRequests.length = 0;
  respondToMessageSearch = async (url) => {
    if (url.pathname !== '/api/openchamber/message-search') return Response.json({ status: 'ok', hits: [], next: null, index: null });
    return Response.json({
      status: 'ok',
      hits: [contentHit('allowed', 'edited /allowed/src/retry.ts')],
      next: null,
      index: { state: 'ready', indexed: 1, total: 1 },
    });
  };
  await act(async () => root.render(<RuntimeAPIProvider apis={filesystemApis}><I18nProvider><SyncProvider sdk={sdk} directory="/allowed"><CommandPalette /></SyncProvider></I18nProvider></RuntimeAPIProvider>));
  await act(async () => {
    await ensureHomeDirectoryResolved();
    await updateDesktopSettings({});
  });
  useProjectsStore.setState({ activeProjectId: 'allowed', projects: [{ id: 'allowed', path: '/allowed' }] });
  useGlobalSessionsStore.setState({
    activeSessions: [session('allowed', '/allowed', 'Fix /allowed/src/retry.ts')],
    archivedSessions: [],
  });

  await typeQuery('/allowed/src/');
  expect(item('filesystem:/allowed/src/retry.ts')).not.toBeNull();
  expect(groups()[0]).toBe('Files');
  expect(document.body.textContent).toContain('Fix /allowed/src/retry.ts');
  expect(messageSearchRequests.length).toBeGreaterThan(0);
  expect(lastRequest().searchParams.get('q')).toBe('/allowed/src/');
});
