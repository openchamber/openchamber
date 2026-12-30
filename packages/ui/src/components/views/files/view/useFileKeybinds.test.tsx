import { afterEach, beforeEach, expect, test } from 'bun:test';
import { openSearchPanel, search } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { useDiffFind, type DiffFindSource } from '@/components/views/diffFind/useDiffFind';
import { useDiffFindSurface } from '@/components/views/diffFind/useDiffFindSurface';
import { getEffectiveShortcutCombo, ShortcutDispatcher, shortcutRegistry } from '@/lib/shortcuts';
import { useFileKeybinds } from './useFileKeybinds';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  Node: browser.Node,
  Element: browser.Element,
  KeyboardEvent: browser.KeyboardEvent,
  MutationObserver: browser.MutationObserver,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  getComputedStyle: browser.getComputedStyle.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});

let root: Root;
let host: HTMLDivElement;
let editorSearchOpen = false;
let mdFindOpen = false;
let mdFindFocusNonce = 0;
let changesFindOpen = false;
const editorViewRef = React.createRef<EditorView>();

const NO_SOURCES: DiffFindSource[] = [];

const ChangesProbe = () => {
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const find = useDiffFind({ sources: NO_SOURCES });
  useDiffFindSurface({ find, visible: true, rootRef, reveal: () => {} });
  changesFindOpen = find.isOpen;
  return (
    <aside data-context-panel="true">
      <header><button type="button" role="tab" data-testid="changes-tab">Changes</button></header>
      <div ref={rootRef} data-find-surface="" />
    </aside>
  );
};

const Probe = ({ isMarkdownPreview, visible = true, hasFile = true }: { isMarkdownPreview: boolean; visible?: boolean; hasFile?: boolean }) => {
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const editorWrapperRef = React.useRef<HTMLDivElement | null>(null);
  const mdPreviewContainerRef = React.useRef<HTMLDivElement | null>(null);
  const canvasWrapperRef = React.useRef<HTMLDivElement | null>(null);
  const [editorSearchOpenState, setEditorSearchOpen] = React.useState(false);
  const [mdFindOpenState, setMdFindOpen] = React.useState(false);
  const [mdFindFocusNonceState, setMdFindFocusNonce] = React.useState(0);
  editorSearchOpen = editorSearchOpenState;
  mdFindOpen = mdFindOpenState;
  mdFindFocusNonce = mdFindFocusNonceState;

  useFileKeybinds({
    canvasState: { canvasWrapperRef },
    editor: { editorViewRef, editorWrapperRef, setIsSearchOpen: setEditorSearchOpen },
    fileSaving: { saveNow: () => {} },
    markdownPreview: {
      mdPreviewContainerRef,
      setMdPreviewFindFocusNonce: setMdFindFocusNonce,
      setMdPreviewFindOpen: setMdFindOpen,
    },
    isMarkdownPreview: () => isMarkdownPreview,
    isMobile: false,
    rootRef,
    visible,
    hasFile,
  });

  return (
    <aside data-context-panel="true">
      <header>
        <button type="button" role="tab" data-testid="file-tab">notes.md</button>
        <input data-testid="panel-input" />
      </header>
      <div ref={rootRef} data-find-surface="">
        <div ref={mdPreviewContainerRef} data-testid="md-preview" />
        <div ref={editorWrapperRef} data-testid="editor" />
      </div>
    </aside>
  );
};

const renderProbe = async (props: { isMarkdownPreview: boolean; visible?: boolean; hasFile?: boolean }) => {
  await act(async () => root.render(<Probe {...props} />));
};

const element = (selector: string): HTMLElement => {
  const node = host.querySelector(selector);
  if (!(node instanceof HTMLElement)) throw new Error(`Missing ${selector}`);
  return node;
};

const pressFindOn = async (target: EventTarget): Promise<boolean | void> => {
  const handler = shortcutRegistry.get('find_in_file');
  if (!handler) throw new Error('find_in_file is not registered');
  let result: boolean | void = undefined;
  const listener = (event: KeyboardEvent) => { result = handler(event); };
  window.addEventListener('keydown', listener);
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', metaKey: true, bubbles: true, cancelable: true }));
  });
  window.removeEventListener('keydown', listener);
  return result;
};

beforeEach(async () => {
  editorSearchOpen = false;
  mdFindOpen = false;
  mdFindFocusNonce = 0;
  changesFindOpen = false;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

test('Cmd/Ctrl+F from the open file tab opens the Markdown preview find bar', async () => {
  await renderProbe({ isMarkdownPreview: true });
  const result = await pressFindOn(element('[data-testid="file-tab"]'));
  expect(result).not.toBe(false);
  expect(mdFindOpen).toBe(true);
  expect(mdFindFocusNonce).toBe(1);
});

test('Cmd/Ctrl+F from the open file tab opens source editor search', async () => {
  await renderProbe({ isMarkdownPreview: false });
  const result = await pressFindOn(element('[data-testid="file-tab"]'));
  expect(result).not.toBe(false);
  expect(editorSearchOpen).toBe(true);
});

test('Cmd/Ctrl+F from the file tab returns focus to source search that is already open', async () => {
  await renderProbe({ isMarkdownPreview: false });
  const view = new EditorView({ doc: 'needle', extensions: [search()], parent: element('[data-testid="editor"]') });
  editorViewRef.current = view;
  try {
    await pressFindOn(element('[data-testid="file-tab"]'));
    openSearchPanel(view);
    const tab = element('[data-testid="file-tab"]');
    tab.focus();
    expect(document.activeElement === tab).toBe(true);
    await pressFindOn(tab);
    expect(document.activeElement === element('.cm-search [main-field]')).toBe(true);
  } finally {
    editorViewRef.current = null;
    view.destroy();
  }
});

test('Cmd/Ctrl+F stays unclaimed for another panel, an editable header control, or a hidden view', async () => {
  await renderProbe({ isMarkdownPreview: true });
  const otherPanel = document.createElement('aside');
  otherPanel.setAttribute('data-context-panel', 'true');
  const otherTab = document.createElement('button');
  otherTab.setAttribute('role', 'tab');
  otherPanel.append(otherTab);
  document.body.append(otherPanel);
  expect(await pressFindOn(otherTab)).toBe(false);
  expect(await pressFindOn(element('[data-testid="panel-input"]'))).toBe(false);
  otherPanel.remove();

  await renderProbe({ isMarkdownPreview: true, visible: false });
  expect(await pressFindOn(element('[data-testid="file-tab"]'))).toBe(false);
  expect(mdFindOpen).toBe(false);
});

for (const first of ['Files', 'Changes']) {
  for (const header of ['Files', 'Changes']) {
    test(`Cmd/Ctrl+F from the ${header} header opens its own find when ${first} registered first`, async () => {
      const files = <Probe key="files" isMarkdownPreview />;
      const changes = <ChangesProbe key="changes" />;
      await act(async () => root.render(first === 'Files' ? [files, changes] : [changes, files]));
      const dispatcher = new ShortcutDispatcher({
        registry: shortcutRegistry,
        getBinding: (id) => getEffectiveShortcutCombo(id),
      });
      let handled = false;
      const listener = (event: KeyboardEvent) => { handled = dispatcher.dispatch(event); };
      window.addEventListener('keydown', listener);
      const tab = element(`[data-testid="${header === 'Files' ? 'file-tab' : 'changes-tab'}"]`);
      await act(async () => {
        tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true }));
      });
      window.removeEventListener('keydown', listener);
      expect({ handled, files: mdFindOpen, changes: changesFindOpen })
        .toEqual({ handled: true, files: header === 'Files', changes: header === 'Changes' });
    });
  }
}
