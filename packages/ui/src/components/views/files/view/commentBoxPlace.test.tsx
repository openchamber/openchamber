import { afterAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { EditorView } from '@codemirror/view';
import { OpenCode } from '@opencode/client';
import type { FileNode } from './fileViewTypes';

const dom = new Window({ url: 'http://localhost' });
Object.assign(globalThis, {
  window: dom, document: dom.document, Document: dom.Document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
  MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver, Node: dom.Node, Element: dom.Element,
  HTMLElement: dom.HTMLElement, Event: dom.Event, CustomEvent: dom.CustomEvent, customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
  getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
  IS_REACT_ACT_ENVIRONMENT: true,
});

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { SyncProvider } = await import('@/sync/sync-context');
const { CodeMirrorEditor } = await import('@/components/ui/CodeMirrorEditor');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { useFileComments } = await import('./useFileComments');
const { useFilePreviewRendering } = await import('./useFilePreviewRendering');

const file: FileNode = { name: 'a.txt', path: '/repo/a.txt', type: 'file' };
const sdk = OpenCode.make({ baseUrl: 'http://comments.test', fetch: () => new Promise<Response>(() => undefined) });
const noop = () => {};
const currentTheme = getDefaultTheme(true);
let comments: ReturnType<typeof useFileComments>;
let view: EditorView | null = null;

const Harness = ({ content }: { content: string }) => {
  const editorViewRef = React.useRef<EditorView | null>(null);
  const pendingPathMoveRef = React.useRef<{ from: string; to: string } | null>(null);
  comments = useFileComments({
    draft: { setDraftContent: noop, setIsSaving: noop }, editor: { editorViewRef },
    fileDocument: { fileContent: content, fileLoading: false, loadedFilePath: file.path, pendingPathMoveRef },
    scope: { runtimeKey: 'local' }, tabs: { selectedFile: file }, isMobile: false, visible: true,
  });
  const { blockWidgets } = useFilePreviewRendering({
    draft: { draftContent: content }, editor: { wrapLines: false }, fileComments: comments,
    fileDocument: { fileError: null, fileLoading: false, filePositionKey: 'a', loadedFilePath: file.path },
    fileEditorExtensions: { editorCode: null, pierreTheme: { light: 'a', dark: 'b' } },
    fileKinds: { canMountCanvas: false, canUseShikiFileView: false, hasCanvas: false, isJson: false, isMarkdown: false },
    filePreviewModes: { getMdViewMode: () => 'edit' }, markdownPreview: { mdPreviewContainerRef: { current: null } },
    scope: { panelRoot: '/repo', root: '/repo' }, tabs: { selectedFile: file, selectedFilePath: file.path }, themes: { currentTheme },
    viewModes: { canvasViewMode: 'edit', jsonViewMode: 'text', mdViewMode: 'edit', textViewMode: 'edit' },
  });
  return <CodeMirrorEditor value={content} onChange={noop} blockWidgets={blockWidgets} onViewReady={(ready) => { view = ready; }} />;
};

const container = document.createElement('div');
document.body.appendChild(container);
const root = createRoot(container);
const render = (content: string) => act(async () => {
  root.render(<I18nProvider><SyncProvider sdk={sdk} directory="/repo"><Harness content={content} /></SyncProvider></I18nProvider>);
});
afterAll(async () => { await act(async () => root.unmount()); });

const lineAboveBox = () => {
  const box = view?.contentDOM.querySelector('[data-widget-id="files-new-comment-input"]');
  return box?.previousElementSibling ? view!.state.doc.lineAt(view!.posAtDOM(box.previousElementSibling)).number : null;
};

test('the comment box stands under the line its comment is saved for after an outside change', async () => {
  await render('one\n\n\n\nfive');
  await act(async () => { comments.setLineSelection({ start: 3, end: 3 }); });
  expect(lineAboveBox()).toBe(3);
  await render('zero\none\n\n\n\nfive');
  expect(lineAboveBox()).toBe(comments.lineSelection?.end ?? null);
});
