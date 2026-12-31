import React, { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

// The editor's own hooks run for real; only the file API, the edge to the server, is replaced.
const dom = new Window({ url: 'http://localhost' });
const globals = {
  window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
  sessionStorage: dom.sessionStorage, Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  customElements: dom.customElements,
  CustomEvent: dom.CustomEvent, requestAnimationFrame: (callback: (time: number) => void) => { queueMicrotask(() => callback(0)); return 0; },
  cancelAnimationFrame: () => {}, IS_REACT_ACT_ENVIRONMENT: true,
  // The app stores ask the server for settings and sessions on import; no server runs here, so they wait.
  fetch: () => new Promise<Response>(() => {}),
};
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries(globals)) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

const { createRoot } = await import('react-dom/client');
const { createWebAPIs } = await import('../../../../../browser/src/api/index');
const { createWebFilesAPI } = await import('../../../../../browser/src/api/files');
const { useFilesViewTabsStore } = await import('@/stores/useFilesViewTabsStore');
const { useUIStore } = await import('@/stores/useUIStore');
const { closeFilesKeepingDrafts, readFileDraft, useFileDraftsStore } = await import('@/lib/fileDrafts');
const { useFileTabs } = await import('./useFileTabs');
const { useFileDocument } = await import('./useFileDocument');
const { useFileDraft, useFileSaving } = await import('./useFileSaving');
const { useFileCanvasState } = await import('./useFileCanvas');
const { useFileDiagram, useFileViewModes } = await import('./useFilePreviewModes');
const { useFileCloseState, useFileClosing } = await import('./useFileClosing');
const { useFileOpening } = await import('./useFileOpening');
const { useFilePreviewModes } = await import('./useFilePreviewModes');
const { useFileOperations } = await import('./useFileOperations');
const { useFileFreshness } = await import('./useFileFreshness');
const { useFileAssets } = await import('./useFileAssets');
const { useFileKinds } = await import('./useFileKinds');
const { renderFileContent } = await import('./renderFileContent');
const { moveWorkspacePath } = await import('../moveWorkspacePath');
const { PdfArtifact } = await import('../previews/PdfArtifact');
const { I18nProvider, useI18n, useI18nStore } = await import('@/lib/i18n');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { clearRuntimeUrlAuthToken, setRuntimeUrlAuthToken } = await import('@/lib/runtime-auth');
const { createRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } = await import('@/lib/runtime-url');
const { notifyWatchedFileChanged } = await import('@/lib/watchedFiles');

const ROOT = '/repo';
const A = '/repo/notes/a.txt';
const B = '/repo/notes/b.txt';
const D = '/repo/notes/d.drawio';
const PDF = '/repo/notes/book.pdf';
const MD = '/repo/notes/c.md';

const disk = new Map<string, string>();
const writes: Array<[string, string]> = [];
let failWrites = false;
let holdWrites = false;
const heldWrites: Array<() => void> = [];
const reads: string[] = [];
let holdStats = false;
const heldStats: Array<() => void> = [];
const stat = async (path: string) => {
  if (holdStats) await new Promise<void>((resolve) => heldStats.push(resolve));
  const content = disk.get(path);
  if (content === undefined) throw new Error('File not found');
  return { path, isFile: true, size: content.length, mtimeMs: writes.length };
};
const web = createWebAPIs();
const files: Omit<typeof web.files, 'statFile'> & { statFile?: typeof stat } = {
  ...web.files,
  statFile: undefined,
  readFile: async (path: string) => {
    reads.push(path);
    return { path, content: disk.get(path) ?? '' };
  },
  writeFile: async (path: string, content: string) => {
    if (failWrites) return { success: false, path };
    if (holdWrites) await new Promise<void>((resolve) => heldWrites.push(resolve));
    writes.push([path, content]);
    disk.set(path, content);
    return { success: true, path };
  },
};

type Editor = {
  draft: ReturnType<typeof useFileDraft>;
  document: ReturnType<typeof useFileDocument>;
  closing: ReturnType<typeof useFileClosing>;
  saving: ReturnType<typeof useFileSaving>;
  previewModes: ReturnType<typeof useFilePreviewModes>;
  operations: ReturnType<typeof useFileOperations>;
};
let editor: Editor | null = null;
// What the Files view would put on screen at each render: the selected file and the text it shows.
const shown: Array<{ path: string | undefined; view: string; text: string }> = [];

const noop = () => {};
let park: (parked: boolean) => void = noop;
const Harness = ({ directory = ROOT }: { directory?: string }) => {
  const [parked, setParked] = React.useState(false);
  park = setParked;
  const { t } = useI18n();
  const fileScopeRef = React.useRef('scope');
  const scope = { parked, root: directory, fileScopeRef, treeActive: false, runtimeKey: 'local' };
  const tabs = useFileTabs({ scope });
  const fileDocument = useFileDocument({ scope });
  const draft = useFileDraft();
  const diagram = useFileDiagram();
  const canvasState = useFileCanvasState();
  const viewModes = useFileViewModes();
  const closeState = useFileCloseState();
  const layout = { setShowMobilePageContent: noop };
  const fileSaving = useFileSaving({ canvasState, diagram, draft, fileDocument, scope, tabs, files, t });
  const fileOpening = useFileOpening({
    canvasState, closeState, diagram, draft,
    fileDirectory: { loadDirectory: async () => {}, loadedDirsRef: React.useRef(new Set<string>()) },
    fileDocument, fileSaving, layout, scope, search: { searchQuery: '', setSearchQuery: noop }, tabs, viewModes,
    isMobile: false, runtime: web.runtime, t, visible: true,
  });
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const closing = useFileClosing({
    canvasState, closeState, draft, fileDocument, fileOpening, fileSaving, layout, rootRef, scope, tabs,
    isMobile: false, onCloseFile: undefined, visible: true,
  });
  const fileKinds = useFileKinds({ canvasState, draft, fileDocument, scope, tabs, viewModes, files });
  const fileAssets = useFileAssets({
    draft, fileDocument, fileKinds, fileSaving, scope, tabs, viewModes, files, isMobile: false, runtime: web.runtime, t,
  });
  useFileFreshness({ diagram, draft, fileDocument, fileSaving, scope, tabs, t, visible: true, keepsPdfPreview: fileAssets.keepsPdfPreview });
  const previewModes = useFilePreviewModes({
    canvasState, diagram, draft, fileDocument,
    fileKinds: { canEdit: true, canMountCanvas: false, guestFileEditor: null, isDrawio: tabs.selectedFile?.path === D, isMarkdown: false },
    fileSaving, markdownPreview: { focusMdPreviewContainer: noop }, scope, tabs, viewModes, files, isMobile: false, t,
  });
  const operations = useFileOperations({
    fileDirectory: { refreshDirectory: async () => {} }, fileDocument, layout, scope: { root: ROOT, panelRoot: ROOT }, tabs, files,
    isMobile: false, onFileDeleted: undefined, t,
  });
  editor = { draft, document: fileDocument, closing, saving: fileSaving, previewModes, operations };
  const record = (view: string, text: string) => { shown.push({ path: tabs.selectedFile?.path, view, text }); return <span />; };
  const loading = <span />;
  const view = renderFileContent({
    artifacts: { artifactPreview: null, fileLoadingState: loading, renderFileErrorState: () => <span /> },
    diagram, draft, fileAssets, fileCanvas: { canvasElement: null }, fileDocument, fileKinds,
    filePreviewModes: { ...previewModes, getMdViewMode: () => 'preview' },
    filePreviewRendering: { renderShikiFileView: (_file, text) => record('code', text), showCanvas: false },
    tabs, viewModes, t,
    htmlContent: () => record('html', fileDocument.fileContent),
    markdownContent: () => record('markdown', fileDocument.fileContent),
    sourceEditor: () => record('editor', draft.draftContent),
  });
  if (view === loading) record('loading', '');
  return fileKinds.isSelectedPdf && !fileDocument.fileError && !fileDocument.fileLoading && !fileAssets.isPdfAssetAuthLoading ? (
    <PdfArtifact
      name="book.pdf"
      sizeBytes={null}
      src={fileAssets.pdfSrc}
      updateAvailable={fileAssets.pdfUpdateAvailable}
      onReload={fileAssets.reloadPdfAsset}
    />
  ) : null;
};

const current = (): Editor => {
  if (!editor) throw new Error('Editor not rendered');
  return editor;
};
const settle = async () => {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => { await Promise.resolve(); });
  }
};
// The tree, a tab click and the tab strip all change the shown file in this store, without the editor.
const show = async (path: string) => {
  await act(async () => {
    useFilesViewTabsStore.getState().addOpenPath(ROOT, path);
    useFilesViewTabsStore.getState().setSelectedPath(ROOT, path);
  });
  await settle();
};
const type = async (text: string) => {
  await act(async () => current().saving.editDraft(text));
};

let root: ReturnType<typeof createRoot>;
let container: HTMLElement;
beforeEach(async () => {
  disk.clear();
  disk.set(A, 'alpha\n');
  disk.set(B, 'bravo\n');
  disk.set(D, '<mxfile>old</mxfile>\n');
  writes.length = 0;
  failWrites = false;
  holdWrites = false;
  heldWrites.length = 0;
  reads.length = 0;
  holdStats = false;
  heldStats.length = 0;
  files.statFile = undefined;
  editor = null;
  shown.length = 0;
  useFilesViewTabsStore.setState({ byRoot: {} });
  useFileDraftsStore.setState({ drafts: {}, pendingClose: null });
  useUIStore.setState({ autoSaveEnabled: false });
  useFilesViewTabsStore.getState().addOpenPath(ROOT, B);
  useFilesViewTabsStore.getState().addOpenPath(ROOT, A);
  useFilesViewTabsStore.getState().setSelectedPath(ROOT, A);
  container = document.createElement('div');
  root = createRoot(container);
  await act(async () => root.render(<I18nProvider><ThemeSystemProvider><Harness /></ThemeSystemProvider></I18nProvider>));
  await settle();
});

afterEach(async () => {
  await act(async () => root.unmount());
});

test('a pinned file keeps its exact remote project on save and when another panel saves its draft', async () => {
  const directory = '/nodes/a1b2c3d4e5f6/work/beta';
  const path = `${directory}/skills/design/SKILL.md`;
  const originalWrite = files.writeFile;
  const originalFetch = globalThis.fetch;
  const requests: Array<[string, unknown]> = [];
  files.writeFile = createWebFilesAPI({ getDirectory: () => ROOT }).writeFile;
  Object.assign(globalThis, {
    fetch: async (url: string, init: RequestInit) => {
      if (new URL(url, 'http://localhost').pathname !== '/api/fs/write') return globals.fetch();
      const header = new Headers(init.headers).get('x-opencode-directory');
      requests.push([decodeURIComponent(header ?? ''), JSON.parse(String(init.body))]);
      return Response.json({ success: true, path });
    },
  });
  try {
    await act(async () => {
      useFilesViewTabsStore.getState().addOpenPath(directory, path);
      useFilesViewTabsStore.getState().setSelectedPath(directory, path);
    });
    const renderPanel = async (directory: string) => {
      await act(async () => root.render(<I18nProvider><ThemeSystemProvider><Harness key={directory} directory={directory} /></ThemeSystemProvider></I18nProvider>));
      await settle();
    };
    await renderPanel(directory);
    await type('first edit');
    await act(async () => { expect(await current().saving.saveDraft()).toBe(true); });
    await type('second edit');
    await renderPanel(ROOT);
    await act(async () => { expect(await current().saving.saveKeptDraft(path)).toBe(true); });
    expect(requests.length).toBe(2);
    for (const [index, [header, body]] of requests.entries()) {
      expect(header).toBe(directory);
      if (!body || typeof body !== 'object' || !('path' in body) || !('content' in body)) {
        throw new Error('Expected a file write with path and content');
      }
      expect(body.path).toBe(path);
      expect(body.content).toBe(index === 0 ? 'first edit' : 'second edit');
    }
  } finally {
    files.writeFile = originalWrite;
    globalThis.fetch = originalFetch;
  }
});

test('typed text waits in its file when another file is shown, and comes back with it', async () => {
  expect(current().document.loadedFilePath).toBe(A);
  await type('alpha\nedited\n');

  await show(B);
  expect(current().document.loadedFilePath).toBe(B);
  expect(current().draft.draftContent).toBe('bravo\n');

  await show(A);
  expect(current().draft.draftContent).toBe('alpha\nedited\n');
  expect(current().saving.isDirty).toBe(true);
  expect(writes).toEqual([]);
  expect(disk.get(A)).toBe('alpha\n');
});

test('with Auto-save on, leaving a file writes its pending text at once', async () => {
  await act(async () => useUIStore.setState({ autoSaveEnabled: true }));
  await type('alpha\nedited\n');

  await show(B);

  expect(writes).toEqual([[A, 'alpha\nedited\n']]);
  expect(readFileDraft(A)).toBeNull();
});

test('closing a tab with unsaved text asks; Discard drops the text, Save writes it', async () => {
  await type('alpha\ndiscarded\n');
  await act(async () => closeFilesKeepingDrafts([A], () => useFilesViewTabsStore.getState().removeOpenPath(ROOT, A)));
  expect(current().closing.askedDraftClose?.paths).toEqual([A]);
  expect(useFilesViewTabsStore.getState().byRoot[ROOT]?.openPaths).toContain(A);

  await act(async () => current().closing.discardDraftsAndClose());
  await settle();
  expect(useFilesViewTabsStore.getState().byRoot[ROOT]?.openPaths).toEqual([B]);
  expect(readFileDraft(A)).toBeNull();
  expect(writes).toEqual([]);

  await show(A);
  await type('alpha\nsaved\n');
  await show(B);
  // Close others from b.txt: only a.txt holds unsaved text, so only it is named.
  await act(async () => closeFilesKeepingDrafts([A], () => useFilesViewTabsStore.getState().removeOpenPath(ROOT, A)));
  expect(current().closing.askedDraftClose?.paths).toEqual([A]);
  await act(async () => { await current().closing.saveDraftsAndClose(); });
  await settle();
  expect(writes).toEqual([[A, 'alpha\nsaved\n']]);
  expect(useFilesViewTabsStore.getState().byRoot[ROOT]?.openPaths).toEqual([B]);
  expect(current().closing.askedDraftClose).toBeNull();
});

test('with Auto-save on, closing saves and closes without asking, and asks when the save fails', async () => {
  await act(async () => useUIStore.setState({ autoSaveEnabled: true }));
  await type('alpha\nedited\n');

  failWrites = true;
  await act(async () => closeFilesKeepingDrafts([A], () => useFilesViewTabsStore.getState().removeOpenPath(ROOT, A)));
  await settle();
  expect(current().closing.askedDraftClose?.paths).toEqual([A]);
  expect(readFileDraft(A)?.draft).toBe('alpha\nedited\n');

  failWrites = false;
  await act(async () => { await current().closing.saveDraftsAndClose(); });
  await settle();
  expect(writes).toEqual([[A, 'alpha\nedited\n']]);
  expect(useFilesViewTabsStore.getState().byRoot[ROOT]?.openPaths).toEqual([B]);

  await show(A);
  await type('alpha\nagain\n');
  await act(async () => closeFilesKeepingDrafts([A], () => useFilesViewTabsStore.getState().removeOpenPath(ROOT, A)));
  await settle();
  expect(current().closing.askedDraftClose).toBeNull();
  expect(writes.at(-1)).toEqual([A, 'alpha\nagain\n']);
  expect(useFilesViewTabsStore.getState().byRoot[ROOT]?.openPaths).toEqual([B]);
});

test('text typed while a save is still writing is neither overwritten by it nor closed away', async () => {
  await act(async () => useUIStore.setState({ autoSaveEnabled: true }));
  holdWrites = true;
  await type('alpha\nfirst\n');
  await act(async () => current().saving.saveNow());
  await settle();
  await type('alpha\nsecond\n');
  await act(async () => closeFilesKeepingDrafts([A], () => useFilesViewTabsStore.getState().removeOpenPath(ROOT, A)));
  await settle();
  await type('alpha\nthird\n');

  holdWrites = false;
  while (heldWrites.length > 0) {
    await act(async () => heldWrites.shift()?.());
    await settle();
  }

  expect(writes.map(([, content]) => content)).toEqual(['alpha\nfirst\n', 'alpha\nthird\n']);
  expect(disk.get(A)).toBe('alpha\nthird\n');
  expect(useFilesViewTabsStore.getState().byRoot[ROOT]?.openPaths).toEqual([B]);
});

test('text typed after the close-save started keeps the tab open and asks', async () => {
  holdWrites = true;
  await type('alpha\nsaved\n');
  await act(async () => closeFilesKeepingDrafts([A], () => useFilesViewTabsStore.getState().removeOpenPath(ROOT, A)));
  const pendingSave = current().closing.saveDraftsAndClose();
  await settle();
  await type('alpha\nnewer\n');
  holdWrites = false;
  await act(async () => heldWrites.shift()?.());
  await act(async () => { await pendingSave; });
  await settle();

  expect(disk.get(A)).toBe('alpha\nsaved\n');
  expect(readFileDraft(A)?.draft).toBe('alpha\nnewer\n');
  expect(useFilesViewTabsStore.getState().byRoot[ROOT]?.openPaths).toContain(A);
  expect(current().closing.askedDraftClose?.paths).toEqual([A]);
});

test('a saved diagram drops the older source text waiting for it, so Auto-save cannot write it back', async () => {
  await show(D);
  await type('<mxfile>source edit</mxfile>\n');
  expect(readFileDraft(D)?.draft).toBe('<mxfile>source edit</mxfile>\n');

  await act(async () => { await current().previewModes.saveDiagramXml(D, '<mxfile>diagram edit</mxfile>\n'); });
  await settle();

  expect(disk.get(D)).toBe('<mxfile>diagram edit</mxfile>\n');
  expect(readFileDraft(D)).toBeNull();
});

test('an editor waiting for its chat to come back writes nothing until it is shown again', async () => {
  const waitOutAutoSave = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 1700)); });
  await act(async () => useUIStore.setState({ autoSaveEnabled: true }));
  await type('alpha\nhidden\n');
  await act(async () => park(true));
  await waitOutAutoSave();
  expect(writes).toEqual([]);
  await act(async () => park(false));
  await waitOutAutoSave();
  expect(writes).toEqual([[A, 'alpha\nhidden\n']]);

  await show(D);
  await act(async () => current().previewModes.handleDiagramChange('<mxfile>before</mxfile>\n'));
  await act(async () => park(true));
  await act(async () => current().previewModes.handleDiagramChange('<mxfile>late</mxfile>\n'));
  await waitOutAutoSave();
  expect(writes).toHaveLength(1);
  await act(async () => park(false));
  await waitOutAutoSave();
  expect(writes.slice(1)).toEqual([[D, '<mxfile>late</mxfile>\n']]);
}, 30_000);

test('Discard in the canvas prompt also drops the text waiting for that file', async () => {
  await type('alpha\nfrom source mode\n');
  expect(readFileDraft(A)).not.toBeNull();

  await act(async () => current().closing.discardAndContinue());
  await settle();

  expect(readFileDraft(A)).toBeNull();
  await show(B);
  await show(A);
  expect(current().draft.draftContent).toBe('alpha\n');
});

test('a large file stays in the editor when the watcher reports its own save before the save finishes', async () => {
  // Above 200 KB the freshness check compares only the file's size and time, never its text.
  const large = `${'x'.repeat(250_000)}\n`;
  disk.set(B, large);
  files.statFile = stat;
  await show(B);
  expect(current().document.loadedFilePath).toBe(B);
  const readsBefore = reads.length;

  await type(`${large}typed\n`);
  holdStats = true;
  let saving: Promise<boolean> = Promise.resolve(false);
  await act(async () => { saving = current().saving.saveDraft(); });
  await settle();
  // The write is done; the watcher reports it while the save still waits for its own check of the file.
  await act(async () => notifyWatchedFileChanged(B));
  await settle();
  holdStats = false;
  // The watcher's check answers first, the save's own check last.
  while (heldStats.length > 0) {
    await act(async () => heldStats.pop()?.());
    await settle();
  }
  await act(async () => { await saving; });
  await settle();

  expect(disk.get(B)).toBe(`${large}typed\n`);
  expect(current().saving.isDirty).toBe(false);
  expect(current().document.loadedFilePath).toBe(B);
  expect(reads.length).toBe(readsBefore);
});

test('a newly shown file never renders with the previous file\'s text', async () => {
  // Rendering a 2 MB one-line JSON as Markdown froze the app for minutes when its tab gave way to a Markdown tab.
  disk.set(MD, '# c\n');
  shown.length = 0;
  await show(MD);

  const forMarkdown = shown.filter((entry) => entry.path === MD);
  expect(forMarkdown.some((entry) => entry.text === 'alpha\n')).toBe(false);
  expect(forMarkdown.at(-1)).toEqual({ path: MD, view: 'markdown', text: '# c\n' });
});

test('a renamed file keeps its text on screen while the new name takes over', async () => {
  const renamed = '/repo/notes/renamed.txt';
  files.rename = async (from: string, to: string) => {
    disk.set(to, disk.get(from) ?? '');
    disk.delete(from);
    return { success: true, path: to };
  };
  await type('alpha\nedited\n');
  shown.length = 0;
  await act(async () => { await moveWorkspacePath(files, { tabs: ROOT, files: ROOT }, A, renamed); });
  await settle();

  expect(useFilesViewTabsStore.getState().byRoot[ROOT]?.selectedPath).toBe(renamed);
  expect(shown.filter((entry) => entry.path === renamed).map((entry) => entry.view)).not.toContain('loading');
  expect(shown.at(-1)).toEqual({ path: renamed, view: 'editor', text: 'alpha\nedited\n' });
});

test('deleting the open file closes its tab, drops its unsaved text and shows the file the next tab names', async () => {
  const deleted: string[] = [];
  files.delete = async (path) => {
    deleted.push(path);
    disk.delete(path);
    return { success: true };
  };
  disk.set(MD, '# c\n');
  await act(async () => {
    useUIStore.setState({ contextPanelByDirectory: {}, autoSaveEnabled: true });
    // b.txt is first in the open list; the panel goes to the tab used last, c.md.
    for (const path of [B, MD, A]) useUIStore.getState().openContextFile(ROOT, path);
  });
  await show(MD);
  await show(A);
  await type('alpha\nedited\n');

  await act(async () => current().operations.handleOpenDialog('delete', { path: A, name: 'a.txt', type: 'file' }));
  await act(async () => { await current().operations.handleDialogSubmit(); });
  await settle();

  expect(deleted).toEqual([A]);
  const panel = useUIStore.getState().contextPanelByDirectory[ROOT];
  expect(panel?.tabs.map((tab) => tab.targetPath)).toEqual([B, MD]);
  expect(useFilesViewTabsStore.getState().byRoot[ROOT]?.selectedPath).toBe(MD);
  expect(current().document.loadedFilePath).toBe(MD);
  expect(shown.at(-1)).toEqual({ path: MD, view: 'markdown', text: '# c\n' });
  expect(readFileDraft(A)).toBeNull();
  expect(current().closing.askedDraftClose).toBeNull();
  // Auto-save writes waiting text when another file shows; it must not bring the deleted file back.
  expect(writes).toEqual([]);
  expect(disk.has(A)).toBe(false);
});

test('a tab without unsaved text closes without asking', async () => {
  let closed = false;
  closeFilesKeepingDrafts([A, B], () => { closed = true; });
  expect(closed).toBe(true);
  expect(useFileDraftsStore.getState().pendingClose).toBeNull();
});

const withOpenPdf = async (check: () => Promise<void>) => {
  const resolver = getRuntimeUrlResolver();
  const locale = useI18nStore.getState().locale;
  const viewerCapability = Object.getOwnPropertyDescriptor(dom.navigator, 'pdfViewerEnabled');
  Object.defineProperty(dom.navigator, 'pdfViewerEnabled', { configurable: true, value: true });
  setRuntimeUrlResolver(createRuntimeUrlResolver({ apiBaseUrl: 'http://localhost' }));
  setRuntimeUrlAuthToken('first', Date.now() + 60_000);
  files.statFile = stat;
  disk.set(PDF, 'old PDF');
  try {
    await act(async () => { await useI18nStore.getState().setLocale('en'); });
    await show(PDF);
    await check();
  } finally {
    await act(async () => { await useI18nStore.getState().setLocale(locale); });
    clearRuntimeUrlAuthToken();
    setRuntimeUrlResolver(resolver);
    if (viewerCapability) Object.defineProperty(dom.navigator, 'pdfViewerEnabled', viewerCapability);
    else Reflect.deleteProperty(dom.navigator, 'pdfViewerEnabled');
  }
};

const reportPdfChange = async () => {
  await act(async () => notifyWatchedFileChanged(PDF));
  await settle();
};

test('a PDF removed and recreated at the same path keeps its frame until Reload', async () => {
  await withOpenPdf(async () => {
    const frame = container.querySelector('iframe');
    if (!frame) throw new Error('Expected the native PDF frame');
    const src = frame.getAttribute('src');
    expect(container.querySelector('button')).toBeNull();

    disk.delete(PDF);
    await reportPdfChange();
    expect(container.querySelector('iframe')).toBe(frame);
    expect(container.querySelector('button')).toBeNull();

    // The observed absence counts as a change even if stat metadata matches.
    disk.set(PDF, 'new PDF');
    await reportPdfChange();
    expect(container.querySelector('iframe')).toBe(frame);
    expect(frame.getAttribute('src')).toBe(src);
    expect(container.querySelector('button')?.textContent).toBe('Reload');

    setRuntimeUrlAuthToken('replacement', Date.now() + 60_000);
    await act(async () => container.querySelector('button')?.click());
    expect(container.querySelector('iframe')?.getAttribute('src')).toContain('oc_url_token=replacement');
    expect(container.querySelector('button')).toBeNull();
  });
});

test('changing the language translates a pending PDF notice without using the renewed asset token', async () => {
  await withOpenPdf(async () => {
    disk.set(PDF, 'updated PDF');
    await reportPdfChange();
    const frame = container.querySelector('iframe');
    if (!frame) throw new Error('Expected the native PDF frame');
    const src = frame.getAttribute('src');
    expect(src).toContain('oc_url_token=first');
    expect(container.querySelector('button')?.textContent).toBe('Reload');

    setRuntimeUrlAuthToken('renewed', Date.now() + 60_000);
    await act(async () => { await useI18nStore.getState().setLocale('uk'); });
    expect(container.querySelector('button')?.textContent).toBe('Перезавантажити');
    expect(container.querySelector('iframe')).toBe(frame);
    expect(frame.getAttribute('src')).toBe(src);
  });
});

process.on('exit', () => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});
