import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import type { InstalledGuest } from '@/lib/guests/types';
import type { GuestItem } from '@openchamber/sdk';

class EventSourceFixture {
  static CLOSED = 2;
  static instances: EventSourceFixture[] = [];
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) { EventSourceFixture.instances.push(this); }
  close() { this.readyState = EventSourceFixture.CLOSED; }
}

const A = 'a1b2c3d4e5f6';
const B = 'b1b2c3d4e5f6';
const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
  Event: browser.Event, CustomEvent: browser.CustomEvent, MouseEvent: browser.MouseEvent, KeyboardEvent: browser.KeyboardEvent,
  HTMLElement: browser.HTMLElement, HTMLAnchorElement: browser.HTMLAnchorElement, Element: browser.Element,
  Node: browser.Node, Text: browser.Text, SVGElement: browser.SVGElement, customElements: browser.customElements,
  MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser, Range: browser.Range,
  XMLSerializer: browser.XMLSerializer, IntersectionObserver: browser.IntersectionObserver,
  ResizeObserver: browser.ResizeObserver, EventSource: EventSourceFixture,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});

type Row = {
  id: string; name: string; icon: string; entry: string; enabled: boolean; folders?: string[];
  attach?: 'dialog';
  capabilities: { requested: string[]; granted: string[] };
  links: { action: 'open' | 'attach'; keys: string[]; urls: { origin: string; identifierPattern: string; patterns: Array<{ path: string }>; itemTemplate: string | null } };
};
const row = (id: string, folders: string[], key = 'TASK', attach?: 'dialog', path = 'job'): Row => ({
  id, name: id, icon: 'apps', entry: 'panel/index.html', enabled: true, capabilities: { requested: ['links'], granted: ['links'] },
  links: { action: 'open', keys: [key], urls: { origin: 'https://tasks.test', identifierPattern: '^[A-Z]+-\\d{1,16}$', patterns: [{ path: `^/${path}/([A-Z]+-\\d{1,16})$` }], itemTemplate: null } },
  ...(attach && { attach }), folders,
});
const attachRow = (id: string, folders: string[]): Row => ({
  ...row(id, folders, 'ATT'),
  links: { action: 'attach', keys: ['ATT'], urls: { origin: 'https://tasks.test', identifierPattern: '^[A-Z]+-\\d{1,16}$', patterns: [{ path: '^/attach/([A-Z]+-\\d{1,16})$' }], itemTemplate: '/attach/{id}' } },
});

const servedByNode = new Map<string, Row[]>();
const realFetch = globalThis.fetch;
globalThis.fetch = async (input) => {
  const address = input instanceof URL ? input.href : input instanceof Request ? input.url : input;
  const pathname = new URL(address, 'http://localhost/').pathname;
  const match = /^\/api\/openchamber\/nodes\/([0-9a-f]{12})\/guests$/.exec(pathname);
  if (match) return Response.json({ guests: servedByNode.get(match[1]) ?? [] });
  if (pathname === '/api/fs/home') return Response.json({ home: '/home/test', chatsRoot: '/chats', canonicalChatsRoot: '/chats', canonicalLegacyChatsRoot: '/home/test/.config/openchamber/chats' });
  if (pathname === '/api/location') return Response.json({ directory: '/window', project: { directory: '/window' } });
  if (pathname === '/api/fs/stat') return Response.json({ exists: false });
  return Response.json([]);
};

const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { opencodeClient } = await import('@/lib/opencode/client');
const { I18nProvider } = await import('@/lib/i18n');
const { MarkdownContent } = await import('../MarkdownRendererImpl');
const { useGuestLinkRules } = await import('@/lib/guests/links');
const { ChatGuestMachine } = await import('../column/ChatGuestMachine');
const { ChatColumnSessionContext, ChatColumnActionsContext } = await import('../chatColumnSession');
const { useOpenTrackerItem } = await import('@/components/sourceBoard/openTrackerItem');
const { useGuestsStore } = await import('@/lib/guests/store');
const { parseGuestCatalogJson } = await import('@/lib/guests/parse');
const { useGuestItemStore } = await import('@/lib/guests/item-store');
const { useGuestDialogStore } = await import('@/lib/guests/dialog-store');
const { useUIStore } = await import('@/stores/useUIStore');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useInputStore } = await import('@/sync/input-store');
const { usePanelItem } = await import('@/components/layout/usePanelItem');
const { ensureChatsRootDirectory, getChatsRoot } = await import('@/lib/chatDirectories');
const { setGuestScopePaths, useGuestScopeStore } = await import('@/lib/guests/folders');
const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
const { guestInWindow } = await import('@/lib/guests/machine-store');

const runtimeKey = getRuntimeKey();
const sdk = OpenCode.make({ baseUrl: 'http://localhost/', fetch: globalThis.fetch });
const childStores = new ChildStoreManager();
const sync = {
  sdk, childStores, runtimeKey, directory: '/window',
  messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  currentDirectory: { get: () => '/window', subscribe: () => () => undefined },
};
const originals = {
  ui: useUIStore.getState(), directory: useDirectoryStore.getState(),
  session: useSessionUIStore.getState(), scope: useGuestScopeStore.getState(),
};
const host = document.createElement('div');
let root: Root | null = null;
const opened: string[] = [];
const originalOpen = browser.open;
beforeAll(() => {
  browser.open = (url?: string) => { opened.push(String(url)); return null; };
  document.body.append(host);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host.innerHTML = '';
  opened.length = 0;
  servedByNode.clear();
  useGuestsStore.setState({ guests: [], status: 'idle' });
  useGuestItemStore.setState({ pendingItemByGuest: {} });
  useGuestDialogStore.setState({ request: null });
  useGuestScopeStore.setState(originals.scope, true);
  useUIStore.setState(originals.ui, true);
  useDirectoryStore.setState(originals.directory, true);
  useSessionUIStore.setState(originals.session, true);
  useInputStore.setState({ pendingGuestIssue: null });
  setGuestScopePaths([]);
  applyNodeMarks(parseNodeMarks([]) ?? []);
});

afterAll(() => { sync.messageLoader.dispose(); globalThis.fetch = realFetch; browser.open = originalOpen; });

const markMachines = () => applyNodeMarks(parseNodeMarks([
  { id: A, name: 'Machine A', state: 'complete', conflicts: 0, reach: 'online', projects: [] },
  { id: B, name: 'Machine B', state: 'complete', conflicts: 0, reach: 'online', projects: [] },
]) ?? []);

const setHubGuests = (rows: Row[]) => {
  const guests = parseGuestCatalogJson(JSON.stringify({ guests: rows }))?.guests ?? [];
  useGuestsStore.setState({ guests, status: 'ready', runtimeKey });
};

const setVisibleWindow = (directory: string, scope: readonly string[] = [directory]) => {
  useDirectoryStore.setState({ currentDirectory: directory });
  useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null, newSessionDraft: { ...originals.session.newSessionDraft, open: false } });
  setGuestScopePaths(scope);
};

const until = async (reached: () => boolean) => {
  for (let round = 0; round < 100 && !reached(); round += 1) await act(async () => {});
  expect(reached()).toBe(true);
};
const waitForRules = () => until(() => host.querySelector('[data-oc-guest-links]') !== null);

function ChatLinks({ content, directory, chipUrl }: { content: string; directory: string; chipUrl?: string }) {
  const guestLinks = useGuestLinkRules();
  const openTrackerItem = useOpenTrackerItem();
  return (
    <>
      <MarkdownContent content={content} directory={directory} mode="static" settled enableFileReferences={false} guestLinks={guestLinks} />
      {chipUrl ? <button type="button" onClick={() => openTrackerItem(chipUrl, directory)}>chip</button> : null}
    </>
  );
}

const renderColumn = async (directory: string, content: string, chipUrl?: string) => {
  root = createRoot(host);
  await act(async () => {
    root?.render(
      <SyncRuntimeContext.Provider value={sync}>
        <I18nProvider>
          <ChatColumnSessionContext.Provider value={{ sessionId: 'ses-pinned', directory }}>
            <ChatColumnActionsContext.Provider value={{ pinned: true, openSession: () => {}, openTimelineDialog: () => {}, focusInput: () => {} }}>
              <ChatGuestMachine>
                <ChatLinks content={content} directory={directory} chipUrl={chipUrl} />
              </ChatGuestMachine>
            </ChatColumnActionsContext.Provider>
          </ChatColumnSessionContext.Provider>
        </I18nProvider>
      </SyncRuntimeContext.Provider>,
    );
  });
};

function ItemProbe({ guestId, guest, directory, onItem }: {
  guestId: string;
  guest: InstalledGuest;
  directory: string;
  onItem: (item: GuestItem | null) => void;
}) {
  const { item } = usePanelItem({ guestId, guest, directory, surface: 'panel', headless: false, itemProp: undefined, panelOpen: true });
  onItem(item);
  return null;
}

const clickAnchor = async (url: string, init: MouseEventInit = {}) => {
  const anchor = Array.from(host.querySelectorAll('a')).find((element) => element.getAttribute('href') === url);
  if (!anchor) throw new Error(`Missing markdown link ${url}`);
  const event = new window.MouseEvent('click', { bubbles: true, cancelable: true, ...init });
  await act(() => { anchor.dispatchEvent(event); });
  return event;
};

const clickChip = async () => {
  const button = host.querySelector('button');
  if (!button) throw new Error('Missing chip');
  await act(() => { button.click(); });
};

test('a pinned chat on machine A next to visible machine B claims by its own machine and folder, keeps dialogs, and opens no panel outside the visible window', async () => {
  markMachines();
  const urlA = 'https://tasks.test/job/JOB-2';
  const urlDialog = 'https://tasks.test/ask/ASK-3';
  const urlB = 'https://tasks.test/job/JOB-4';
  const pinnedA = `/nodes/${A}/pinned`;
  const visibleB = `/nodes/${B}/window`;
  servedByNode.set(A, [row('tasks', ['/pinned']), row('ask', ['/pinned'], 'ASK', 'dialog', 'ask')]);
  servedByNode.set(B, [row('tasks', ['/window'])]);
  setVisibleWindow(visibleB);
  await renderColumn(pinnedA, `[Job A](${urlA}) [Ask](${urlDialog})`);
  await until(() => guestInWindow(`node:${A}:ask`) !== undefined && guestInWindow(`node:${A}:tasks`) !== undefined);
  await waitForRules();

  await clickAnchor(urlA);
  expect(opened).toEqual([urlA]);
  expect(useGuestItemStore.getState().pendingItemByGuest).toEqual({});
  expect(useUIStore.getState().contextPanelByDirectory[pinnedA]).toBeUndefined();
  expect(useUIStore.getState().contextPanelByDirectory[visibleB]).toBeUndefined();

  opened.length = 0;
  await clickAnchor(urlDialog);
  expect(opened).toEqual([]);
  expect(useGuestDialogStore.getState().request).toEqual({
    guestId: `node:${A}:ask`,
    item: { kind: 'link', identifier: 'ASK-3', url: urlDialog },
  });

  // Machine B in the visible window still opens its own visible panel.
  await act(async () => root?.unmount());
  root = null;
  host.innerHTML = '';
  opened.length = 0;
  useGuestDialogStore.setState({ request: null });
  await renderColumn(visibleB, `[Job B](${urlB})`);
  await until(() => guestInWindow(`node:${B}:tasks`) !== undefined);
  await waitForRules();
  await clickAnchor(urlB);
  expect(opened).toEqual([]);
  expect(useUIStore.getState().contextPanelByDirectory[visibleB]).toBeDefined();
  expect(Object.keys(useGuestItemStore.getState().pendingItemByGuest)).toEqual([`node:${B}:tasks`]);
});

test('a link and a chip in a pinned chat do not claim an extension allowed only in the visible window folder, and leave no hidden panel or waiting item', async () => {
  markMachines();
  const url = 'https://tasks.test/job/JOB-2';
  const pinned = `/nodes/${A}/pinned`;
  const visible = `/nodes/${A}/window`;
  servedByNode.set(A, [row('tasks', ['/window'])]);
  setVisibleWindow(visible);
  await renderColumn(pinned, `[Job](${url})`, url);
  await until(() => guestInWindow(`node:${A}:tasks`) !== undefined);
  await act(async () => {});

  await clickAnchor(url);
  expect(opened).toEqual([url]);
  await clickChip();
  expect(opened).toEqual([url, url]);
  expect(useGuestItemStore.getState().pendingItemByGuest).toEqual({});
  expect(useUIStore.getState().contextPanelByDirectory[pinned]).toBeUndefined();
  expect(useUIStore.getState().contextPanelByDirectory[visible]).toBeUndefined();
});

test('a link and a chip in a pinned chat open their panel in the visible window folder, never in the pinned folder', async () => {
  markMachines();
  const url = 'https://tasks.test/job/JOB-2';
  const pinned = `/nodes/${A}/pinned`;
  const visible = `/nodes/${A}/window`;
  servedByNode.set(A, [row('tasks', ['/pinned', '/window'])]);
  setVisibleWindow(visible);
  await renderColumn(pinned, `[Job](${url})`, url);
  await until(() => guestInWindow(`node:${A}:tasks`) !== undefined);
  await waitForRules();

  const meta = await clickAnchor(url, { metaKey: true });
  expect(meta.defaultPrevented).toBe(false);
  expect(Object.keys(useGuestItemStore.getState().pendingItemByGuest)).toEqual([]);
  expect(useUIStore.getState().contextPanelByDirectory[visible]).toBeUndefined();
  opened.length = 0;

  await clickAnchor(url);
  expect(opened).toEqual([]);
  expect(useUIStore.getState().contextPanelByDirectory[visible]).toBeDefined();
  expect(useUIStore.getState().contextPanelByDirectory[pinned]).toBeUndefined();
  expect(Object.keys(useGuestItemStore.getState().pendingItemByGuest)).toEqual([`node:${A}:tasks`]);
  const delivered: GuestItem[] = [];
  const probeHost = document.createElement('div');
  document.body.append(probeHost);
  const probeRoot = createRoot(probeHost);
  const machineGuest = guestInWindow(`node:${A}:tasks`);
  if (!machineGuest) throw new Error('Missing machine guest');
  await act(async () => {
    probeRoot.render(<ItemProbe guestId={`node:${A}:tasks`} guest={machineGuest} directory={visible} onItem={(item) => { if (item) delivered.push(item); }} />);
  });
  await until(() => delivered.length === 1);
  expect(delivered).toEqual([{ kind: 'link', identifier: 'JOB-2', url }]);
  expect(useGuestItemStore.getState().pendingItemByGuest).toEqual({});
  await act(async () => probeRoot.unmount());
  probeHost.remove();

  await act(async () => root?.unmount());
  root = null;
  host.innerHTML = '';
  useUIStore.setState(originals.ui, true);
  useGuestItemStore.setState({ pendingItemByGuest: {} });

  await renderColumn(pinned, 'chip only', url);
  await until(() => guestInWindow(`node:${A}:tasks`) !== undefined);
  await waitForRules();
  await clickChip();
  expect(opened).toEqual([]);
  expect(useUIStore.getState().contextPanelByDirectory[visible]).toBeDefined();
  expect(useUIStore.getState().contextPanelByDirectory[pinned]).toBeUndefined();
  expect(Object.keys(useGuestItemStore.getState().pendingItemByGuest)).toEqual([`node:${A}:tasks`]);
});

test('a draft open in another chat does not widen a pinned chat scope, while an attach identifier still makes its chip', async () => {
  markMachines();
  await ensureChatsRootDirectory();
  expect(getChatsRoot()).toBe('/chats');
  const url = 'https://tasks.test/job/JOB-2';
  const pinned = '/pinned';
  setHubGuests([row('tasks', ['/chats']), attachRow('attach', ['/chats'])]);
  useDirectoryStore.setState({ currentDirectory: '/window' });
  useSessionUIStore.setState({
    currentSessionId: null,
    currentSessionDirectory: null,
    newSessionDraft: { ...originals.session.newSessionDraft, open: true, target: 'chat', directoryOverride: null, bootstrapPendingDirectory: null, preparedChatDirectory: '/chats/draft' },
  });
  setGuestScopePaths(['/chats', '/chats/draft']);
  await renderColumn(pinned, `[Job](${url}) ATT-7`, url);
  await waitForRules();
  await until(() => host.querySelector('[data-oc-guest-link]') !== null);

  await clickAnchor(url);
  expect(opened).toEqual([url]);
  await clickChip();
  expect(opened).toEqual([url, url]);
  expect(useGuestItemStore.getState().pendingItemByGuest).toEqual({});
  expect(useUIStore.getState().contextPanelByDirectory[pinned]).toBeUndefined();
  expect(useUIStore.getState().contextPanelByDirectory['/chats/draft']).toBeUndefined();

  const attach = host.querySelector<HTMLAnchorElement>('[data-oc-guest-link]');
  if (!attach) throw new Error('Missing attach identifier');
  await act(() => { attach.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  expect(useInputStore.getState().pendingGuestIssue).toEqual({
    providerId: 'attach', id: 'ATT-7', title: 'ATT-7', url: 'https://tasks.test/attach/ATT-7', kind: 'issue',
  });
  expect(useInputStore.getState().pendingGuestIssueTarget).toBe('ses-pinned');
});
