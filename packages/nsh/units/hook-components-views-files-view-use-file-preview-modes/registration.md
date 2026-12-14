# hook: components/views/files/view/useFilePreviewModes

Port: `src/ported/components/views/files/view/useFilePreviewModes.tsx` (`useFileViewModes`, `useFileDiagram`, `useFilePreviewModes`, plus `storedPreviewMode`, `storedJsonMode`, the three storage keys, `DiagramEditorHandle` and `FilePreviewModesModules`). Tests: `tests/ported/components/views/files/view/useFilePreviewModes.test.ts`. Source only, not run.

## Replaced

- `toast` from `@/components/ui` (sonner) becomes `src/ui/toast.ts`'s `toast`, with the same `error` call and `id` option.
- `diagramEditorRef: RefObject<ComponentRef<typeof DiagramEditor>>` (the React draw.io component) becomes `RefObject<DiagramEditorHandle | null>`, `DiagramEditorHandle` being `{ getXml(): string }`, what `src/ui/diagram-editor.tsx` hands to a `{ current }` ref. `useFileSaveButtons` and `useFileToolbar` read only `getXml()` from it, as in React.
- Modules not in `shared-modules.json` come in through the `modules` argument (`FilePreviewModesModules`), typed by the packages/ui functions and called as React calls them: `isMarkdownFile`, `isHtmlFile`, `opensInFileCanvas` (`fileViewKinds`), `useFilesViewTabsStore` (only `getState()`), `isFilePathMoveInFlight` (`lib/filePathMoves`), `fileEncodingSaveErrorMessage` and `fileEncodingToastId` (`fileEncodingSaveError`), `discardFileDrafts`, `queueFileWrite` and `readFileDraft` (`lib/fileDrafts`). The Files view passes packages/ui's own functions once those modules are admitted.
- The three `localStorage` reads and their `try/catch` become `storedPreviewMode` and `storedJsonMode`, and the writes one `writeStored`; same keys, same accepted values, same fallback to the settings default. `localStorage` is NSH's (`src/host/storage.ts`).
- The `openchamber:file-viewer-preview-mode-changed` listener stays on `window` (NSH's host window, `src/host/window.ts`, where `emitToPackagesUi` dispatches it). Its `detail` is parsed with zod instead of cast; `Boolean(detail.enabled)` as React.
- `requestAnimationFrame`, `cancelAnimationFrame`, `setTimeout` stay: NSH has them.
- Everything else is React's code unchanged: per-path modes, the canEdit fallback to view, the stat read for the artifact size, the Markdown preview focus, the draw.io and canvas toggles across two frames with the selected-path check, the diagram save path with the draft and move guards, autosave, unsupported canvas handling.

## Not ported

Nothing.

## Depends on

`useFileKinds` and `useFileMarkdownPreview` types come from their ports in `src/ported`. `@/components/views/files/fileCanvas` (`EMPTY_CANVAS_READ`) and `@/stores/useConfigStore` are shared or known.

## Tests

React has none. The ported test checks the stored mode reads: a stored mode wins, an absent or unknown value gives the settings default, and JSON has its own key.

## Importers in packages/ui

`components/views/FilesView.tsx`; as a type, `buildFileModeActions.tsx`, `buildFileSourceActions.tsx`, `renderFileContent.tsx`, `renderFileSaveStatus.tsx`, `useArtifactPreview.tsx`, `useFileAssets.tsx`, `useFileCanvas.tsx`, `useFileFreshness.tsx`, `useFileKeybinds.tsx`, `useFileKinds.tsx`, `useFileMarkdownPreview.tsx`, `useFileNavigation.tsx`, `useFileOpening.tsx`, `useFilePreviewRendering.tsx`, `useFileSaveButtons.tsx`, `useFileSaving.tsx`, `useFileToolbar.tsx`. Units: `files-view`, `render-file-content`, `render-file-save-status`, `use-artifact-preview`, `use-file-assets`, `use-file-canvas`, `use-file-preview-rendering`, `use-file-toolbar`.
