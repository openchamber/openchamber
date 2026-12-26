import { afterAll, afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { Message, Part } from '@/lib/opencode/model';

const NODE = 'a1b2c3d4e5f6';
const PULL = 'https://github.com/o/r/pull/4';
const SOURCE = `See [the fix](${PULL}).`;

class EventSourceFixture {
  static CLOSED = 2;
  readyState = 1;
  constructor(readonly url: string) {}
  close() { this.readyState = EventSourceFixture.CLOSED; }
}

const browser = new Window({ url: 'http://localhost/' });
browser.document.write('<!doctype html><html><head></head><body></body></html>');
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
  Event: browser.Event, CustomEvent: browser.CustomEvent, MouseEvent: browser.MouseEvent, KeyboardEvent: browser.KeyboardEvent,
  HTMLElement: browser.HTMLElement, HTMLAnchorElement: browser.HTMLAnchorElement, Element: browser.Element, Node: browser.Node, Text: browser.Text,
  SVGElement: browser.SVGElement, MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser, XMLSerializer: browser.XMLSerializer,
  IntersectionObserver: browser.IntersectionObserver, ResizeObserver: browser.ResizeObserver, customElements: browser.customElements,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
});

const pictures: HTMLElement[] = [];
const pictureObserver = new MutationObserver((records) => {
  for (const added of records.flatMap((record) => Array.from(record.addedNodes))) {
    if (added instanceof HTMLElement && added.hasAttribute('data-message-image-export')) pictures.push(added);
  }
});
pictureObserver.observe(document.body, { childList: true });

const guestRow = (label: string, folders: string[]) => ({
  id: 'prs', name: 'PRs', icon: 'apps', entry: 'panel.html', enabled: true, folders,
  capabilities: { requested: ['inlineWidgets'], granted: ['inlineWidgets'] },
  inlineWidgets: [{
    name: 'PrStatus', args: ['id'], content: false,
    urls: { origin: 'https://github.com', identifierPattern: '^\\d{1,16}$', patterns: [{ path: '^/o/r/pull/(\\d{1,16})$' }] },
    widget: { parts: [{ text: `${label} #{id}` }] },
  }],
});
let onMachine: ReturnType<typeof guestRow>[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input) => {
  const { pathname } = new URL(input instanceof Request ? input.url : String(input), 'http://localhost/');
  if (pathname === `/api/openchamber/nodes/${NODE}/guests`) return Response.json({ guests: onMachine });
  if (pathname === '/api/fs/home') return Response.json({ home: '/home/test' });
  if (pathname === '/api/location') return Response.json({ directory: '/window', project: { directory: '/window' } });
  return Response.json([]);
};

const { createRoot } = await import('react-dom/client');
const { OpenCode } = await import('@opencode/client');
const { SyncContext, SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { opencodeClient } = await import('@/lib/opencode/client');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { I18nProvider } = await import('@/lib/i18n');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { ChatColumnActionsContext, ChatColumnSessionContext } = await import('../chatColumnSession');
const { ChatGuestMachine } = await import('../column/ChatGuestMachine');
const { MarkdownContent } = await import('../MarkdownRendererImpl');
const { useGuestInlineWidgetRules } = await import('@/lib/guests/inline-widgets');
const { useGuestsStore } = await import('@/lib/guests/store');
const { guestInWindow, subscribeGuests, useMachineGuestsWatch } = await import('@/lib/guests/machine-store');
const { parseGuestCatalogJson } = await import('@/lib/guests/parse');
const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
const { useMessageSelectionStore } = await import('@/stores/useMessageSelectionStore');
const { MessageSelectionBar } = await import('./MessageSelectionBar');

const runtimeKey = getRuntimeKey();
const childStores = new ChildStoreManager();
const sync = {
  sdk: OpenCode.make({ baseUrl: 'http://localhost/', fetch: globalThis.fetch }), childStores, runtimeKey, directory: '/window',
  messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  currentDirectory: { get: () => '/window', subscribe: () => () => undefined },
};
// SAFETY: the bar reads only `vscode` from the runtime APIs.
const apis = { runtime: { platform: 'web', isDesktop: false, isVSCode: false } } as RuntimeAPIs;
const user: Message = { id: 'u1', sessionID: 'ses', role: 'user', time: { created: 1 } };
const reply: Message = { id: 'a1', sessionID: 'ses', role: 'assistant', agent: 'build', providerID: 'acme', modelID: 'small', time: { created: 2, completed: 3 } };
const text = (id: string, messageID: string, value: string): Part => ({ id, messageID, sessionID: 'ses', type: 'text', text: value });

function Chat({ directory, forwardTarget }: { directory: string; forwardTarget?: { sessionId: string; directory: string | null } }) {
  useMachineGuestsWatch(NODE);
  const rules = useGuestInlineWidgetRules();
  return <>
    <div data-screen=""><MarkdownContent content={SOURCE} directory={directory} mode="static" settled enableFileReferences={false} inlineWidgets={rules} /></div>
    <MessageSelectionBar sessionId="ses" directory={directory} isMobile={false} radius="0" forwardTarget={forwardTarget} />
  </>;
}

const host = document.createElement('div');
document.body.append(host);
let root = createRoot(host);
// React commits on its own here, as in a browser: inside `act` it would hold every update until the wait ends.
const until = async (reached: () => boolean) => {
  if (reached()) return;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
  await new Promise<void>((resolve) => {
    const check = () => {
      if (!reached()) return;
      observer.disconnect();
      stop();
      resolve();
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    const stop = subscribeGuests(check);
  });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await act(async () => {});
};
afterEach(async () => {
  await act(async () => root.unmount());
  root = createRoot(host);
  pictures.length = 0;
});
afterAll(() => {
  pictureObserver.disconnect();
  sync.messageLoader.dispose();
  globalThis.fetch = realFetch;
  return browser.happyDOM.abort();
});

const widgetTexts = (element: Element | null | undefined) => Array.from(element?.querySelectorAll('[data-oc-inline-widget]') ?? [], (widget) => widget.textContent);

const renderBar = async (directory: string, forwardTarget?: { sessionId: string; directory: string | null }) => {
  await act(async () => {
    childStores.ensureChild(directory, { bootstrap: false }).setState({
      message: { ses: [user, reply] }, part: { u1: [text('p1', 'u1', 'Where?')], a1: [text('p2', 'a1', SOURCE)] },
    });
  });
  await act(async () => root.render(
    <I18nProvider><RuntimeAPIContext.Provider value={apis}><SyncRuntimeContext.Provider value={sync}><SyncContext.Provider value={sync}>
      <ChatColumnSessionContext.Provider value={{ sessionId: 'ses', directory }}>
        <ChatColumnActionsContext.Provider value={{ pinned: true, openSession: () => {}, openTimelineDialog: () => {}, focusInput: () => {} }}>
          <ChatGuestMachine><Chat directory={directory} forwardTarget={forwardTarget} /></ChatGuestMachine>
        </ChatColumnActionsContext.Provider>
      </ChatColumnSessionContext.Provider>
    </SyncContext.Provider></SyncRuntimeContext.Provider></RuntimeAPIContext.Provider></I18nProvider>,
  ));
};

const share = async (directory: string) => {
  await act(async () => { applyNodeMarks(parseNodeMarks([{ id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: 'online', projects: [] }]) ?? []); });
  childStores.ensureChild(directory, { bootstrap: false }).setState({
    message: { ses: [user, reply] }, part: { u1: [text('p1', 'u1', 'Where?')], a1: [text('p2', 'a1', SOURCE)] },
  });
  await act(async () => root.render(
    <I18nProvider><RuntimeAPIContext.Provider value={apis}><SyncRuntimeContext.Provider value={sync}><SyncContext.Provider value={sync}>
      <ChatColumnSessionContext.Provider value={{ sessionId: 'ses', directory }}>
        <ChatColumnActionsContext.Provider value={{ pinned: true, openSession: () => {}, openTimelineDialog: () => {}, focusInput: () => {} }}>
          <ChatGuestMachine><Chat directory={directory} /></ChatGuestMachine>
        </ChatColumnActionsContext.Provider>
      </ChatColumnSessionContext.Provider>
    </SyncContext.Provider></SyncRuntimeContext.Provider></RuntimeAPIContext.Provider></I18nProvider>,
  ));
  await until(() => guestInWindow(`node:${NODE}:prs`) !== undefined);
  await act(async () => { useMessageSelectionStore.getState().begin('ses', 'answer:u1'); });
  const save = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-message-selection-bar] button')).at(-1);
  await act(async () => { save?.click(); });
  await until(() => pictures.length === 1);
  return { screen: widgetTexts(host.querySelector('[data-screen]')), picture: widgetTexts(pictures[0]) };
};

const setLocalGuest = (folders: string[]) => useGuestsStore.setState({
  status: 'ready', runtimeKey, guests: parseGuestCatalogJson(JSON.stringify({ guests: [guestRow('Here', folders)] }))?.guests ?? [],
});

test('an exported answer draws the widgets of the chat\'s own computer', async () => {
  setLocalGuest([]);
  onMachine = [guestRow('There', [])];
  expect(await share(`/nodes/${NODE}/repo`)).toEqual({ screen: ['There #4'], picture: ['There #4'] });
});

test('an exported answer keeps the link where the extension is off for the chat\'s folder', async () => {
  onMachine = [guestRow('There', ['/other'])];
  setLocalGuest(['/other']);
  expect(await share('/repo')).toEqual({ screen: [], picture: [] });
  expect(pictures[0]?.querySelector(`a[href="${PULL}"]`)?.textContent).toBe('the fix');
});

test('batch forwarding writes the selected units into the parent draft bucket and collapses the panel', async () => {
  const { getInlineCommentDraftKey, useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
  const { useBtwStore } = await import('@/stores/useBtwStore');
  useInlineCommentDraftStore.setState({ drafts: {} });
  useBtwStore.setState({ byParent: {} });
  await renderBar('/repo', { sessionId: 'parent', directory: '/parent' });
  await act(async () => {
    const store = useMessageSelectionStore.getState();
    store.begin('ses', 'prompt:u1');
    store.toggle('ses', 'answer:u1');
  });
  const forward = [...host.querySelectorAll<HTMLButtonElement>('[data-message-selection-bar] button')]
    .find((button) => button.textContent?.trim() === 'Forward to main chat');
  expect(forward).toBeDefined();
  await act(async () => { forward?.click(); });
  const key = getInlineCommentDraftKey(runtimeKey, '/parent', 'parent');
  const drafts = key ? useInlineCommentDraftStore.getState().drafts[key] ?? [] : [];
  expect(drafts.map((draft) => [draft.sideChat, draft.source, draft.code])).toEqual([
    ['user', 'chat-quote', 'Where?'],
    ['assistant', 'chat-quote', SOURCE],
  ]);
  expect(useBtwStore.getState().byParent.parent?.collapsed).toBe(true);
  expect(useMessageSelectionStore.getState().selection).toBeNull();
  useInlineCommentDraftStore.setState({ drafts: {} });
  useBtwStore.setState({ byParent: {} });
});

test('an exported answer draws a widget allowed in the chat\'s folder', async () => {
  setLocalGuest(['/repo']);
  onMachine = [guestRow('There', [])];
  expect(await share('/repo')).toEqual({ screen: ['Here #4'], picture: ['Here #4'] });
});
