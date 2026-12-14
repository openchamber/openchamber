# hook: components/views/files/view/useFileKinds

Port: `src/ported/components/views/files/view/useFileKinds.tsx` (`useFileKinds`, plus the `FileKindsModules` type). Source only, not run.

## Replaced

- Modules not in `shared-modules.json` come in through the `modules` argument (`FileKindsModules`), typed by the packages/ui functions and called where React calls them: `getDisplayPath` (`fileViewPaths`), `isMarkdownFile`, `isJsonFile`, `isHtmlFile` (`fileViewKinds`), and `useEnterpriseMode` (`stores/useEnterprisePolicyStore`), a store hook the port calls on every render, as React does.
- `useRuntimeAPIs` was imported only for its type and is now `import type`.
- Everything else is React's code unchanged: every kind flag, `canEdit` (needs `files.writeFile`), the guest file editor match (`useGuestFileEditor`, `lib/guests/file-editors`, shared) and its binary canvas written to `binaryCanvasRef`, the guest catalog status (`useGuestsStore`, shared), `canMountCanvas` against `GUEST_FILE_EDITOR_CONTENT_MAX`, `canUseShikiFileView`, `isEditingFile` and `sourceEditorShown`.

## Not ported

Nothing.

## Depends on

`useFileViewModes` types come from the `useFilePreviewModes` port. `useFileCanvasState`, `useFileDocument`, `useFileDraft`, `useFileScope` and `useFileTabs` are typed from packages/ui, as the other ported Files hooks do.

## Tests

React has none, and the module is React's expressions unchanged; its consumers' units (source editor, toolbar, content) show what each flag decides.

## Importers in packages/ui

`components/views/FilesView.tsx`; as a type, `buildFileActions.tsx`, `buildFileModeActions.tsx`, `buildFileSourceActions.tsx`, `renderFileContent.tsx`, `renderFileExtensionNotice.tsx`, `renderFileSaveStatus.tsx`, `renderFileSourceEditor.tsx`, `renderFileToolbarPath.tsx`, `useArtifactPreview.tsx`, `useFileAssets.tsx`, `useFileCanvas.tsx`, `useFileClipboard.tsx`, `useFileEditorExtensions.tsx`, `useFileImageFullscreen.tsx`, `useFileImageLoading.tsx`, `useFileImageNavigation.tsx`, `useFileKeybinds.tsx`, `useFileMarkdownPreview.tsx`, `useFileNavigation.tsx`, `useFilePreviewModes.tsx`, `useFilePreviewRendering.tsx`, `useFileToolbar.tsx`. Units: `files-view`, `render-file-content`, `render-file-extension-notice`, `render-file-save-status`, `render-file-source-editor`, `render-file-toolbar-path`, `use-artifact-preview`, `use-file-assets`, `use-file-canvas`, `use-file-preview-rendering`, `use-file-toolbar`.
