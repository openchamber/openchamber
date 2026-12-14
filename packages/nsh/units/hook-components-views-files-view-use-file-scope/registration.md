# hook: components/views/files/view/useFileScope

Port: `src/ported/components/views/files/view/useFileScope.tsx`. Source only, not run. Runs under `useHook`.

## Replaced

- Seven imports that `shared-modules.json` does not admit become one new argument, `modules: FileScopeModules`, typed from packages/ui's own declarations (`import type`, no run-time edge): `useZoneInteractive` (`components/layout/zoneInteractiveContext`), `useGitStatus` and `useGitStore` (`stores/useGitStore`, its graph imports Base UI and sonner), `useDirectoryShowHidden` and `useFilesViewShowGitignored` (their graph imports `@capacitor/app` and heic2any), `useEffectiveDirectory`, `useDraftRemoteTarget`, and `normalizePath` (`fileViewPaths`, which calls `localeCompare`). The caller passes packages/ui's functions once the shared-ts sweep admits them, or NSH counterparts with the same signatures until then: the Files screen already reads "show hidden" and "hide gitignored" as fixed values and takes the panel directory as a prop, so `() => true`, `() => false` and `() => directory` fit there.
- `panelContentDirectory` (`lib/spaces/space-creation-requests`) is admitted and imported as in React.
- Everything else is React's code unchanged: the scope keys (`fileScope`, `treeScope`) and their refs, `treeEnabled` on phones only, `treeActive`, the git status read only while the tree is active.

## Not ported

Nothing. The return value has React's shape and types, so units typed against `ReturnType<typeof useFileScope>` from packages/ui (`use-file-assets`, `use-file-tree-rendering`, `render-file-tree-panel`) take it as is.

## Tests

packages/ui has no test of this hook.

## Importers in packages/ui

Called by `components/views/FilesView.tsx` (unit `files-view`; in NSH the Files screen builds `FilesViewBindings` and calls it). Every other files view module reads it only as a type: `renderFileTreePanel`, `useFileAssets`, `useFileClosing`, `useFileDirectory`, `useFileDocument`, `useFileEditorExtensions`, `useFileExternalActions`, `useFileFreshness`, `useFileImageLoading`, `useFileImageNavigation`, `useFileKinds`, `useFileNavigation`, `useFileOpening`, `useFileOperations`, `useFilePreviewModes`, `useFilePreviewRendering`, `useFileSaving`, `useFileSearch`, `useFileTabs`, `useFileTreeRendering`, `useFileUploads`.
