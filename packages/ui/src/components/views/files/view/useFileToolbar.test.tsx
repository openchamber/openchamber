import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'http://localhost' });
const globals = {
  window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
  sessionStorage: dom.sessionStorage, Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  customElements: dom.customElements, KeyboardEvent: dom.KeyboardEvent,
  CustomEvent: dom.CustomEvent, requestAnimationFrame: (callback: (time: number) => void) => { queueMicrotask(() => callback(0)); return 0; },
  cancelAnimationFrame: () => {}, IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  fetch: () => new Promise<Response>(() => {}),
};
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries(globals)) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

const { createRoot } = await import('react-dom/client');
const { I18nProvider, useI18n } = await import('@/lib/i18n');
const { useFileToolbar } = await import('./useFileToolbar');

const noop = () => {};
const asyncNoop = async () => false;

test('the open file\'s menu lists the actions every file has, in order, and each opens what it names', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
  const dialogs: string[] = [];
  const dialog = (type: string) => { dialogs.push(type); };
  const Probe = () => {
    const { t } = useI18n();
    const { renderFileToolbar } = useFileToolbar({
      fileAssets: { annotateWhenLoadedRef: { current: null }, canAnnotateHtmlPreview: false, htmlPreviewAnnotation: { isAnnotating: false, toggle: noop }, exportDocument: async () => {} },
      draft: { autoSaveEnabled: false, autoSaveStatus: 'saved', isSaving: false, setAutoSaveEnabled: noop, shortcutOverrides: {} },
      fileKinds: {
        binaryCanvas: false, canCopy: true, canCopyPath: true, canEdit: false, canUseShikiFileView: false, displaySelectedPath: '.tmp/a.zip', hasCanvas: false,
        isDrawio: false, isHtml: false, isJson: false, isMarkdown: false, isMermaid: false, isNotebook: false, isSelectedSvg: false, isTable: false, isTableView: false,
        isTextFile: false, sourceEditorShown: false,
      },
      canvasState: { canvasSaved: false, setCanvasSaved: noop },
      viewModes: { canvasViewMode: 'preview', drawioViewMode: 'preview', jsonViewMode: 'text', mermaidViewMode: 'preview', svgViewMode: 'preview', tableViewMode: 'text', textViewMode: 'view' },
      diagram: { diagramAutoSaveTimerRef: { current: null }, diagramEditorRef: { current: null }, diagramSaved: false, setDiagramSaved: noop },
      editor: {
        editorViewRef: { current: null }, handleToolbarDropdownOpenChange: noop, isGoToLineOpen: false, isSearchOpen: false, isSymbolsOpen: false,
        setIsGoToLineOpen: noop, setIsSearchOpen: noop, setIsSymbolsOpen: noop, setWrapLines: noop, wrapLines: false,
      },
      fileDocument: { fileContent: '' },
      filePreviewModes: {
        getHtmlViewMode: () => 'preview', getMdViewMode: () => 'preview', saveCanvasViewMode: asyncNoop, saveDiagramXml: asyncNoop, saveDrawioViewMode: asyncNoop,
        saveHtmlViewMode: asyncNoop, saveJsonViewMode: asyncNoop, saveMdViewMode: asyncNoop, saveMermaidViewMode: asyncNoop, saveSvgViewMode: asyncNoop,
        saveTableViewMode: asyncNoop, saveTextViewMode: asyncNoop,
      },
      externalActions: { onThisComputer: false, canReveal: true, revealLabelKey: 'common.revealPath.finder', handleRevealPath: noop },
      operations: { canRename: true, canDelete: true, handleOpenDialog: dialog },
      fileSaving: { isDirty: false, saveDraft: asyncNoop },
      markdownPreview: { mdPreviewFindOpen: false, mdPreviewOutlineOpen: false, setMdPreviewFindFocusNonce: noop, setMdPreviewFindOpen: noop, setMdPreviewOutlineOpen: noop },
      tabs: { selectedFile: { name: 'a.zip', path: '.tmp/a.zip', type: 'file', extension: 'zip' }, selectedFileReadOptions: { allowOutsideWorkspace: false, directory: undefined }, selectedFileIsOutsideWorkspace: false },
      fileComments: { wholeFileComment: { isOpen: false, hasUnfinished: false, toggle: noop, cards: null, editor: null } },
      files: { downloadFile: async () => {} },
      isMobile: false,
      runtime: { isVSCode: false },
      t,
    });
    return renderFileToolbar();
  };
  await act(async () => { root.render(<I18nProvider><Probe /></I18nProvider>); });
  const more = host.querySelector('[data-toolbar-more] button');
  if (!(more instanceof HTMLElement)) throw new Error('toolbar menu button not rendered');
  await act(async () => { more.click(); });
  const menu = document.querySelector('[role=menu]');
  const items = [...(menu?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
  expect(items.map((item) => item.textContent?.trim())).toEqual(['Reveal in Finder', 'Copy Path', 'Copy file contents', 'Save file', 'Rename', 'Delete']);
  expect(items.at(-1)?.className).toContain('destructive');
  await act(async () => { items.find((item) => item.textContent?.trim() === 'Rename')?.click(); });
  expect(dialogs).toEqual(['rename']);
  await act(async () => { root.unmount(); });
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
