import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { Session } from '@/lib/opencode/model';
import type { SyncRuntime } from '@/sync/sync-runtime-context';
import type { SessionMenuSlots } from './sessionMenuSlots';

const browser = new Window({ url: 'http://localhost' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({ window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent, navigator: browser.navigator, localStorage: browser.localStorage, Element: browser.Element, HTMLElement: browser.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
  descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { value, configurable: true });
}

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { useSessionDisplayStore } = await import('@/stores/useSessionDisplayStore');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { useSessionPinnedStore } = await import('@/stores/useSessionPinnedStore');
const { SessionActionsMenuItems } = await import('./SessionActionsMenuItems');

const slots: SessionMenuSlots = {
  Item: (props: React.ComponentProps<'button'>) => <button type="button" {...props} />,
  Separator: () => <hr />,
  Sub: ({ children }: React.PropsWithChildren) => <div data-submenu>{children}</div>,
  SubTrigger: ({ children }: React.PropsWithChildren) => <div data-trigger>{children}</div>,
  SubContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
};
const session: Session = {
  id: 'first', title: 'first', directory: '/wt', projectID: 'project', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
};
const noop = () => undefined;
const initialDisplay = useSessionDisplayStore.getState();
// SAFETY: the export hook reads only these two fields until an export runs, and no test here exports.
const runtime = { runtimeKey: 'server-test', childStores: new ChildStoreManager() } as SyncRuntime;
const originalFetch = globalThis.fetch;
const worktreePins: unknown[] = [];
const pinnedSessions = new Set<string>();
let stopWatching: () => void;
let root: Root;

beforeEach(() => {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  worktreePins.length = 0;
  pinnedSessions.clear();
  stopWatching = useSessionPinnedStore.subscribe((state) => state.ids.forEach((id) => pinnedSessions.add(id)));
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input instanceof Request ? input : new URL(String(input), 'http://localhost'), init);
    const url = new URL(request.url);
    if (url.pathname.endsWith('/worktrees/pin')) {
      const body: unknown = await request.json();
      worktreePins.push([url.searchParams.get('directory'), body]);
      return Response.json(body);
    }
    return Response.json({});
  }, { preconnect: () => undefined });
  useSessionDisplayStore.setState({ pinLists: [{ id: 'release', name: 'Release' }] });
});

afterEach(async () => {
  await act(async () => root.unmount());
  useSessionDisplayStore.setState(initialDisplay);
  stopWatching();
  globalThis.fetch = originalFetch;
  document.body.replaceChildren();
});

afterAll(async () => {
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const submenu = (label: string) => [...document.querySelectorAll('[data-submenu]')]
  .find((entry) => entry.querySelector('[data-trigger]')?.textContent === label);
const choose = (label: string, item: string) => act(async () => {
  [...(submenu(label)?.querySelectorAll('button') ?? [])].find((button) => button.textContent === item)?.click();
});
const render = (worktreePin?: { directory: string; list: string }) => act(async () => root.render(
  <I18nProvider>
    <SyncRuntimeContext.Provider value={runtime}>
    <SessionActionsMenuItems
      session={session} directory="/wt" open={false} slots={slots} archived={false} pinned={false} worktreePin={worktreePin}
      work={null} projectId={null} currentWorktree={null} descendants={[]} startWorktreeLoad={null} folders={null}
      onRename={noop} onExport={noop} onMoveSession={noop} onArchive={noop} onRestore={null} onDelete={noop}
    />
    </SyncRuntimeContext.Provider>
  </I18nProvider>,
));

for (const list of ['pinned', 'release']) {
  test(`an unpinned conversation moves and clears its worktree's pin in ${list} without pinning itself`, async () => {
    await render({ directory: '/wt', list });
    await choose('Pin worktree to', list === 'pinned' ? 'Release' : 'Pinned');
    await choose('Pin worktree to', 'Unpin worktree');
    expect(worktreePins).toEqual([
      ['/wt', list === 'pinned' ? { pinned: true, list: 'release' } : { pinned: true }],
      ['/wt', { pinned: false }],
    ]);
    expect(pinnedSessions.size).toBe(0);
    // Its own pin stays a separate choice.
    expect(submenu('Pin to')?.textContent).not.toContain('Unpin');
    await choose('Pin to', 'Release');
    expect(pinnedSessions.size).toBe(1);
    expect(worktreePins).toHaveLength(2);
  });
}

test('a conversation whose worktree is not pinned offers only its own pin', async () => {
  await render();
  expect(submenu('Pin to')).toBeDefined();
  expect(submenu('Pin worktree to')).toBeUndefined();
});
