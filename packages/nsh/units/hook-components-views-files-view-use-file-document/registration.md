# hook: components/views/files/view/useFileDocument

Port: `src/ported/components/views/files/view/useFileDocument.tsx`. Source only, not run. Runs under `useHook`.

## Replaced

- Nothing of React's code. The hook reads no DOM: it is state and refs for the open document. Its imports are type-only (`fileStatChange`, `fileEditorContent`, `lib/api/types`, the port of `useFileScope`) apart from `getRuntimeKey`, which `nsh.json` aliases to `src/state/runtime-switch.ts`. That getter reads a signal, so under `useHook` a runtime switch renders the hook again and `filePositionKey` follows it, as React's next render does.

## Not ported

Nothing.

## Tests

packages/ui has no test of this hook.

## Importers in packages/ui

Called by `components/views/FilesView.tsx` (unit `files-view`; in NSH the Files screen calls it for `FilesViewBindings`). Read as a type by `renderFileContent`, `renderFileHtmlPreview`, `renderFileImageFullscreen`, `renderFileMarkdownPreview`, `renderFileSourceEditor`, `useArtifactPreview`, `useFileAssets`, `useFileCanvas`, `useFileClipboard`, `useFileClosing`, `useFileComments`, `useFileDirectory`, `useFileFreshness`, `useFileImageLoading`, `useFileKinds`, `useFileNavigation`, `useFileOpening`, `useFileOperations`, `useFilePreviewModes`, `useFilePreviewRendering`, `useFileReadAloud`, `useFileSaving`, `useFileToolbar`.
