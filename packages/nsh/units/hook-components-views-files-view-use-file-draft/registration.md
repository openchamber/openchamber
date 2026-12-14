# hook: components/views/files/view/useFileDraft

Port: `src/ported/components/views/files/view/useFileSaving.tsx` (`useFileDraft`). packages/ui defines it in `useFileSaving.tsx` beside `useFileSaving`, and the port keeps that file, so `import { useFileDraft, useFileSaving } from ".../useFileSaving"` stays the same path. Source only, not run. Runs under `useHook`.

## Replaced

- Nothing. It is React state and refs plus three `useUIStore` selectors (`autoSaveEnabled`, `shortcutOverrides`, `setAutoSaveEnabled`); `stores/useUIStore` is admitted (`known`) and runs through NSH's state binding.

## Not ported

Nothing.

## Tests

packages/ui has no test of this hook.

## Importers in packages/ui

Called by `components/views/FilesView.tsx` (unit `files-view`; in NSH the Files screen calls it for `FilesViewBindings`). Read as a type by `buildFileSourceActions`, `renderFileContent`, `renderFileDiscardDialog`, `renderFileSaveStatus`, `renderFileSourceEditor`, `useArtifactPreview`, `useFileAssets`, `useFileCanvas`, `useFileClosing`, `useFileComments`, `useFileFreshness`, `useFileKinds`, `useFileNavigation`, `useFileOpening`, `useFilePreviewModes`, `useFilePreviewRendering`, `useFileSaving`, `useFileToolbar`.
