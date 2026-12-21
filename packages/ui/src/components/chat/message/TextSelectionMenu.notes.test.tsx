import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { I18nProvider } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useProjectContextStore } from '@/stores/useProjectContextStore';
import { useUIStore } from '@/stores/useUIStore';
import { ChatColumnSessionContext, ChatTranscriptDirectoryContext } from '../chatColumnSession';
import { dispatchFrameSelection } from './frameSelection';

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
let rangeMocks: { mockRestore(): void }[] = [];
let createdNotes: unknown[] = [];
const sdk = OpenCode.make({ baseUrl: 'http://selection.test', fetch: () => new Promise<Response>(() => undefined) });
const projects = useProjectsStore.getState().projects;

const originalFetch = globalThis.fetch;
globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://runtime.test');
  if (url.pathname.startsWith('/api/project-context/') && url.pathname.endsWith('/notes') && init?.method === 'POST') {
    const sent: unknown = JSON.parse(String(init.body));
    createdNotes.push(sent);
    const note = { id: `note-${createdNotes.length}`, body: 'saved', source: 'selection', pinned: false, createdAt: 1, updatedAt: 1 };
    return Response.json({ note, context: { notes: [note], todos: [], plans: [] } });
  }
  return Response.json({ error: 'Unavailable in this fixture' }, { status: 503 });
}, originalFetch);
afterAll(() => {
  globalThis.fetch = originalFetch;
});

beforeEach(() => {
  win = new Window({ url: 'http://localhost' });
  previous = DOM_GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const values = { window: win, document: win.document, navigator: win.navigator, Node: win.Node, Element: win.Element,
    HTMLElement: win.HTMLElement, Text: win.Text, CustomEvent: win.CustomEvent, DOMRect: win.DOMRect, MutationObserver: win.MutationObserver, ResizeObserver: win.ResizeObserver,
    localStorage: win.localStorage, getComputedStyle: win.getComputedStyle.bind(win), requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win), FileReader: win.FileReader, File: win.File, ClipboardEvent: win.ClipboardEvent,
    DataTransfer: win.DataTransfer, CSS: win.CSS, IS_REACT_ACT_ENVIRONMENT: true };
  for (const name of DOM_GLOBAL_NAMES) Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
  useUIStore.setState({ isMobile: false });
  useProjectsStore.setState({ projects: [{ id: 'project-1', path: directory }] });
  createdNotes = [];
  rangeMocks = [
    spyOn(window.Range.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(40, 300, 80, 16)),
  ];
  scroller = document.createElement('div');
  scroller.setAttribute('data-scrollbar', 'chat');
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, 800, 1000);
  scroller.innerHTML = '<div data-message-id="msg_answer"><div data-chat-quote-root="true" data-message-text-export-root="true"><p>Calls bind arguments first</p></div></div>';
  const host = document.createElement('div');
  document.body.append(scroller, host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  for (const mock of rangeMocks) mock.mockRestore();
  useProjectsStore.setState({ projects });
  useProjectContextStore.getState().reset();
  for (const [name, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  void win.happyDOM.close();
});

const render = (menu: React.ReactNode) => act(async () => root.render(
  <SyncProvider sdk={sdk} directory={directory}>
    <I18nProvider>
      <ChatColumnSessionContext.Provider value={column}>{menu}</ChatColumnSessionContext.Provider>
    </I18nProvider>
  </SyncProvider>,
));

const selectAnswerText = () => act(async () => {
  const text = scroller.querySelector('p')?.firstChild;
  if (!(text instanceof win.Text)) throw new Error('fixture text missing');
  document.getSelection()?.setBaseAndExtent(text, 0, text, 10);
  document.dispatchEvent(new window.Event('selectionchange'));
});

const addToNotes = () => act(async () => {
  const button = [...document.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === 'Add to notes');
  if (!button) throw new Error('Add to notes is not offered');
  button.click();
  for (let round = 0; round < 40; round += 1) await Promise.resolve();
});

test('a note from text selected in a message saves that message with the session', async () => {
  await render(<TextSelectionMenu containerRef={{ current: scroller }} readingKey={sessionId} answerSelection canReadAloud={false} />);
  await selectAnswerText();
  await addToNotes();

  expect(createdNotes).toEqual([{ body: 'Calls bind', source: 'selection', origin: { sessionId, messageId: 'msg_answer' } }]);
});

test('a note from text selected in an assistant page saves the message that drew the page', async () => {
  const page = document.createElement('div');
  const frame = document.createElement('iframe');
  page.appendChild(frame);
  document.body.appendChild(page);
  await render(<TextSelectionMenu containerRef={{ current: page }} readingKey="msg_page" frameSelections canReadAloud={false} />);
  await act(async () => {
    dispatchFrameSelection(frame, { text: 'Words on the page', rect: { top: 10, left: 20, width: 80, height: 16 } });
  });
  await addToNotes();

  expect(createdNotes).toEqual([{ body: 'Words on the page', source: 'selection', origin: { sessionId, messageId: 'msg_page' } }]);
});

test('a note from text selected in the /btw panel names the session and no message', async () => {
  await render(
    <ChatTranscriptDirectoryContext.Provider value={directory}>
      <TextSelectionMenu containerRef={{ current: scroller }} readingKey="btw-session" answerSelection canReadAloud={false} />
    </ChatTranscriptDirectoryContext.Provider>,
  );
  await selectAnswerText();
  await addToNotes();

  expect(createdNotes).toEqual([{ body: 'Calls bind', source: 'selection', origin: { sessionId } }]);
});
