# hook: components/views/files/view/useFileTabs

Port: `src/ported/components/views/files/view/useFileTabs.tsx`. Source only, not run. Runs under `useHook`.

## Replaced

- `useFilesViewTabsStore` (`stores/useFilesViewTabsStore`, its graph reaches `lib/desktop.ts`) and `normalizePath`, `toComparablePath`, `isPathWithinRoot` (`fileViewPaths`, which calls `localeCompare`) are not admitted in `shared-modules.json`, so they come in a new argument, `modules: FileTabsModules`, typed from packages/ui's declarations. The store is a Zustand bound hook; passed in, it runs through NSH's state binding (`zustand` aliased to `src/state/zustand.ts`) like any admitted store, so the hook renders only when its slice changes.
- The four functions now sit in the `useCallback`, `useMemo` and `useEffect` dependency lists, since they are arguments rather than module bindings. Passed as module functions they never change, so nothing reruns that React does not rerun.
- `useFileScope` is imported as a type from its port (`./useFileScope`).
- Everything else is React's code unchanged: open and expanded paths per root, the selected path falling back to the first open tab and being written back when it is no longer open, `toFileNode`, the read options for files outside the workspace.

## Not ported

Nothing. The return value has React's shape and types.

## Tests

packages/ui has no test of this hook; `useFilesViewTabsStore`'s own tests run in the shared-ts sweep (125 cases, same in QuickJS).

## Importers in packages/ui

Called by `components/views/FilesView.tsx` (unit `files-view`; in NSH the Files screen calls it for `FilesViewBindings`). Read as a type by `buildFileActions`, `renderFileContent`, `renderFileHtmlPreview`, `renderFileImageFullscreen`, `renderFileMarkdownPreview`, `renderFileOpenInApps`, `renderFileTreePanel`, `useArtifactPreview`, `useFileAssets`, `useFileCanvas`, `useFileClosing`, `useFileComments`, `useFileDirectory`, `useFileEditorExtensions`, `useFileExternalActions`, `useFileFreshness`, `useFileImageFullscreen`, `useFileImageLoading`, `useFileImageNavigation`, `useFileKinds`, `useFileLanguage`, `useFileMarkdownPreview`, `useFileNavigation`, `useFileOpening`, `useFileOperations`, `useFilePreviewModes`, `useFilePreviewRendering`, `useFileSaveButtons`, `useFileSaving`, `useFileToolbar`, `useFileTreeRendering`.
