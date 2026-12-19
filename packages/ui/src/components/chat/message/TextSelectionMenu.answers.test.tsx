import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { I18nProvider } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { SyncProvider } from '@/sync/sync-context';
import { useUIStore } from '@/stores/useUIStore';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { ChatColumnSessionContext } from '../chatColumnSession';
import { MobileCommentComposerContext } from '../composer/comment/MobileCommentComposerContext';
import { createMobileCommentDraftController } from '../composer/comment/mobileCommentDraft';

const importWindow = new Window();
const importGlobals = ['window', 'document'] as const;
const previousImportGlobals = importGlobals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
Object.defineProperty(globalThis, 'window', { value: importWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, 'document', { value: importWindow.document, configurable: true, writable: true });
const { createRoot } = await import('react-dom/client');
const { TextSelectionMenu } = await import('./TextSelectionMenu');
for (const [name, descriptor] of previousImportGlobals) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else Reflect.deleteProperty(globalThis, name);
}
void importWindow.happyDOM.close();

const directory = '/repo';
const sessionId = 'session-1';
const column = { sessionId, directory };
const DOM_GLOBAL_NAMES = ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'Text', 'CustomEvent', 'DOMRect', 'MutationObserver', 'ResizeObserver', 'localStorage', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FileReader', 'File', 'ClipboardEvent', 'DataTransfer', 'CSS', 'IS_REACT_ACT_ENVIRONMENT'] as const;

let win: Window;
let previous: (readonly [string, PropertyDescriptor | undefined])[];
let root: Root;
let scroller: HTMLElement;
let settings: ReturnType<typeof useUIStore.getState>;
let rangeMocks: { mockRestore(): void }[] = [];
const quoteRect = function (this: Range) {
  return this.startContainer.isConnected ? new DOMRect(40, 300, 80, 16) : new DOMRect(0, 0, 0, 0);
};
const lineList = function (this: Range): DOMRectList {
  const line = quoteRect.call(this);
  return Object.assign([line], { item: (index: number) => (index === 0 ? line : null) });
};
const sdk = OpenCode.make({ baseUrl: 'http://selection.test', fetch: () => new Promise<Response>(() => undefined) });

beforeEach(async () => {
  win = new Window({ url: 'http://localhost' });
  previous = DOM_GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const values = { window: win, document: win.document, navigator: win.navigator, Node: win.Node, Element: win.Element,
    HTMLElement: win.HTMLElement, Text: win.Text, CustomEvent: win.CustomEvent, DOMRect: win.DOMRect, MutationObserver: win.MutationObserver, ResizeObserver: win.ResizeObserver,
    localStorage: win.localStorage, getComputedStyle: win.getComputedStyle.bind(win), requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win), FileReader: win.FileReader, File: win.File, ClipboardEvent: win.ClipboardEvent,
    DataTransfer: win.DataTransfer, CSS: win.CSS, IS_REACT_ACT_ENVIRONMENT: true };
  for (const name of DOM_GLOBAL_NAMES) Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
  settings = useUIStore.getState();
  useUIStore.setState({ isMobile: false });
  scroller = document.createElement('div');
  scroller.setAttribute('data-scrollbar', 'chat');
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, 800, 1000);
  rangeMocks = [
    spyOn(window.Range.prototype, 'getBoundingClientRect').mockImplementation(quoteRect),
    spyOn(window.Range.prototype, 'getClientRects').mockImplementation(lineList),
  ];
  scroller.innerHTML = `
    <div data-message-id="first"><div data-chat-quote-root="true" data-message-text-export-root="true"><p>Checking the source before the answer</p></div></div>
    <div data-message-id="second" data-message-slice="a"><div data-chat-quote-root="true" data-message-text-export-root="true"><p>The second answer starts here</p></div></div>
    <div data-message-id="second"><div data-chat-quote-root="true" data-message-text-export-root="true"><p>and it ends here</p>
      <div data-chat-quote-root="true"><p>A page card inside the answer</p></div></div></div>
    <div data-message-id="prompt"><p>The prompt the user wrote</p></div>`;
  const host = document.createElement('div');
  document.body.append(scroller, host);
  root = createRoot(host);
  const controller = createMobileCommentDraftController();
  controller.setScope({ runtimeKey: getRuntimeKey(), directory, sessionKey: sessionId });
  await act(async () => root.render(
    <SyncProvider sdk={sdk} directory={directory}>
      <I18nProvider>
        <MobileCommentComposerContext.Provider value={controller}>
          <ChatColumnSessionContext.Provider value={column}>
            <TextSelectionMenu containerRef={{ current: scroller }} readingKey={sessionId} answerSelection canReadAloud={false} />
          </ChatColumnSessionContext.Provider>
        </MobileCommentComposerContext.Provider>
      </I18nProvider>
    </SyncProvider>,
  ));
});

afterEach(async () => {
  await act(async () => root.unmount());
  for (const mock of rangeMocks) mock.mockRestore();
  useInlineCommentDraftStore.setState({ drafts: {} });
  useUIStore.setState({ isMobile: settings.isMobile });
  for (const [name, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  void win.happyDOM.close();
});

const textIn = (selector: string, index = 0): Text => {
  const node = scroller.querySelectorAll(selector)[index]?.firstChild;
  if (!(node instanceof win.Text)) throw new Error(`No text in ${selector}`);
  return node;
};
const select = (anchor: Text, anchorOffset: number, focus: Text, focusOffset: number) => act(async () => {
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset);
  document.dispatchEvent(new window.Event('selectionchange'));
});
const type = (key: string) => act(async () => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
});
const editor = () => document.querySelector('[contenteditable="true"]');
const closeEditor = () => act(async () => {
  editor()?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
});

test('one menu takes a selection in any answer of the transcript', async () => {
  await select(textIn('[data-message-id="first"] p'), 9, textIn('[data-message-id="first"] p'), 19);
  await type('W');
  expect(editor()?.textContent).toBe('W');
  await closeEditor();
  await select(textIn('[data-message-id="second"] p'), 4, textIn('[data-message-id="second"] p'), 10);
  await type('X');
  expect(editor()?.textContent).toBe('X');
});

test('a comment on a triple-clicked paragraph quotes the paragraph and keeps its place in the answer', async () => {
  const body = scroller.querySelector('[data-message-id="first"] [data-chat-quote-root]');
  const next = scroller.querySelector('[data-message-id="second"]');
  if (!body || !next) throw new Error('fixture element missing');
  body.insertAdjacentHTML('beforeend', '<div data-message-footer=""><span>Model name</span></div>');
  await act(async () => {
    document.getSelection()?.setBaseAndExtent(textIn('[data-message-id="first"] p'), 0, next, 0);
    document.dispatchEvent(new window.Event('selectionchange'));
  });
  await type('W');
  expect(editor()?.textContent).toBe('W');
  await act(async () => {
    editor()?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  const drafts = Object.values(useInlineCommentDraftStore.getState().drafts).flat();
  expect(drafts).toHaveLength(1);
  expect(drafts[0]?.code).toBe('Checking the source before the answer');
  expect(drafts[0]?.anchor?.text.trim()).toBe('Checking the source before the answer');
});

test('a backward drag across two slices of one answer belongs to that answer', async () => {
  const end = textIn('[data-message-id="second"] p', 1);
  await select(end, 7, textIn('[data-message-id="second"] p'), 4);
  await type('W');
  expect(editor()?.textContent).toBe('W');
});

test('a selection in a prompt or in a page card inside an answer is not the answers\' menu', async () => {
  await select(textIn('[data-message-id="prompt"] p'), 0, textIn('[data-message-id="prompt"] p'), 6);
  await type('W');
  expect(editor()).toBeNull();
  const card = textIn('[data-message-id="second"] [data-chat-quote-root] [data-chat-quote-root] p');
  await select(card, 0, card, 6);
  await type('W');
  expect(editor()).toBeNull();
});

test('an open comment follows its quote when the answer body is drawn again', async () => {
  const text = textIn('[data-message-id="first"] p');
  await select(text, 9, text, 19);
  await type('W');
  const highlightTop = () => document.querySelector<HTMLElement>('.oc-chat-comment-rect')?.style.top;
  expect(highlightTop()).toBe('300px');
  const body = scroller.querySelector('[data-message-id="first"] [data-chat-quote-root]');
  await act(async () => {
    body?.replaceWith(body.cloneNode(true));
    await new Promise((resolve) => win.requestAnimationFrame(() => resolve(null)));
  });
  await act(async () => { window.dispatchEvent(new window.Event('resize')); });
  expect(editor()?.textContent).toBe('W');
  expect(highlightTop()).toBe('300px');
});

test('a second transcript on screen does not take a selection in the first one', async () => {
  const other = document.createElement('div');
  other.setAttribute('data-scrollbar', 'chat');
  other.getBoundingClientRect = () => new DOMRect(0, 0, 800, 1000);
  other.innerHTML = '<div data-message-id="other"><div data-chat-quote-root="true" data-message-text-export-root="true"><p>Another chat</p></div></div>';
  const host = document.createElement('div');
  document.body.append(other, host);
  const second = createRoot(host);
  try {
    await act(async () => second.render(
      <SyncProvider sdk={sdk} directory={directory}>
        <I18nProvider>
          <ChatColumnSessionContext.Provider value={column}>
            <TextSelectionMenu containerRef={{ current: other }} readingKey="other-session" answerSelection canReadAloud={false} />
          </ChatColumnSessionContext.Provider>
        </I18nProvider>
      </SyncProvider>,
    ));
    const text = textIn('[data-message-id="first"] p');
    await select(text, 9, text, 19);
    expect(document.querySelectorAll('.app-region-no-drag.fixed.z-50')).toHaveLength(1);
  } finally {
    await act(async () => second.unmount());
    other.remove();
    host.remove();
  }
});
