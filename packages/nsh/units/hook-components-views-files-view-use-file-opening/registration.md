# hook: components/views/files/view/useFileOpening

Port: `src/ported/components/views/files/view/useFileOpening.tsx`. Source only, not run. Runs under `useHook`.

## Replaced

- Imports that `shared-modules.json` does not admit come in a new argument, `modules: FileOpeningModules`, typed from packages/ui's declarations:
  - `whenLayoutSettled` (`lib/layoutAnimation`, reads `document` and `requestAnimationFrame`): React waits for a running panel animation before it puts a loaded file in the editor. NSH animates panels natively and has no counterpart of the module's holds; the caller passes `() => Promise.resolve()` unless its own column animation (`EditorTreeColumn`) should hold the load, which is the Files screen's call.
  - `rebaseMovedPath`, `rebaseMovedPathKeys`, `subscribeToFilePathMoves` (`lib/filePathMoves`), `useFilesViewTabsStore` (read with `getState()` to tell a stale load), `getContextFileSizeLimitMessage` (`lib/contextFileOpenGuard`, sonner in its graph), `readFileDraft` (`lib/fileDrafts`), `getAncestorPaths` (`fileViewPaths`), `isDirectoryReadError` (`fileViewEntries`), `isMarkdownFile`, `opensInFileCanvas`, `isJsonFile`, `isHtmlFile` (`fileViewKinds`).
  As arguments they sit in the dependency lists; module functions never change identity, so nothing reruns that React does not rerun.
- Types come from the ports where one exists: `useFileCanvasState` from NSH's `src/ui/use-file-canvas.tsx`, `useFileCloseState` and `useFileSearch` from their ports, and `useFileDirectory`, `useFileDocument`, `useFileDraft`, `useFileSaving`, `useFileScope`, `useFileTabs` from this set. `useFileLayout`, `useFileDiagram`, `useFileViewModes` are packages/ui's types. `useRuntimeAPIs` and `useI18n` were value imports used only as types and are now `import type`.
- Admitted as in React: `fileEditorContent` (`initialFileTextMode`), `lib/fileOpenLimits`, `lib/toolHelpers`, `getRuntimeKey` (aliased to `src/state/runtime-switch.ts`).
- Everything else is React's code: a load per selected file that drops its answer when the selection, scope or runtime moved; images, PDFs and binaries shown without reading text; the size limit and large delimited tables; binary text detection; a kept draft restored over the loaded text; the text view mode per path; a path that turns out to be a folder expanded in the tree instead; the discard prompt before leaving a dirty canvas; view modes and the loaded document following a moved path.

## What is real in NSH

With `fileSaving` from the port of `useFileSaving` (`files` from `getRegisteredRuntimeAPIs().files`), selecting a file reads it and puts it in the editor. `runtime.isDesktop` comes from the same registered APIs.

## Waits on

The shared-ts sweep admitting `lib/filePathMoves`, `stores/useFilesViewTabsStore`, `lib/fileDrafts` (all three reach `lib/desktop.ts`), `lib/contextFileOpenGuard`, `fileViewPaths`, `fileViewEntries`, `fileViewKinds`. Until then the caller passes them; the tabs store has no NSH counterpart, so the selection the hook follows needs `useFilesViewTabsStore` itself.

## Tests

packages/ui has no test of this hook alone; `unsavedText.test.tsx` mounts it with the other files view hooks and is not ported (see `hook-components-views-files-view-use-file-saving`).

## Importers in packages/ui

Called by `components/views/FilesView.tsx` (unit `files-view`; in NSH the Files screen calls it for `FilesViewBindings.treeRows.fileOpening` and `tree.fileOpening`). Read as a type by `renderFileTreePanel`, `useFileClosing`, `useFileNavigation`, `useFileTreeRendering`.
