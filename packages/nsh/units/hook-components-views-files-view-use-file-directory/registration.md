# hook: components/views/files/view/useFileDirectory

Port: `src/ported/components/views/files/view/useFileDirectory.tsx`. Source only, not run. Runs under `useHook`.

## Replaced

- `document.hidden` and the `visibilitychange` listener become NSH's `lifecycle()`: the hook reads it while it renders, so under `useHook` the app going to the background and back renders it again, and an effect refreshes the folders on screen when it comes back while the tree is on screen and `files.listDirectory` exists, which is when React's listener was attached. The 8 s refresh timer checks `untracked(lifecycle) !== "background"` where React checked `!document.hidden`.
- `sortNodes`, `normalizePath`, `isAbsolutePath`, `expandedFoldersOnScreen` (`fileViewPaths`, calls `localeCompare`) and `shouldIgnoreEntryName` (`fileViewEntries`, reaches `fileViewPaths`) are not admitted and come in a new argument, `modules: FileDirectoryModules`, typed from packages/ui's declarations. As arguments they sit in the dependency lists; module functions never change identity.
- The entry check `entry && typeof entry.name === "string" && entry.name.length > 0` is `entry?.name` truthy, the same test for the typed `listDirectory` answer (the anti-slop rules refuse a `typeof` narrowing).
- `useRuntimeAPIs` was a value import used only as a type and is now `import type`.
- `useFileDocument`, `useFileScope` and `useFileTabs` are types from their ports; `useFileLayout` is packages/ui's type.
- Admitted as in React: `DirectoryRequests`, `areDirectoryNodesEqual`, `opencodeClient` (`known`), `getRuntimeKey` (aliased to `src/state/runtime-switch.ts`).
- Everything else is React's code: one request per folder through `DirectoryRequests`, answers dropped when the tree scope or runtime moved, a vanished expanded folder collapsed instead of shown as an error, a scope change clearing the open document, the root and the expanded folders on screen listed while the tree is on screen and refreshed when it comes back.

## What is real in NSH

All of it once the caller passes `files` (`getRegisteredRuntimeAPIs().files`) and the five path functions. The tree only lists while `scope.treeActive` (phones, `treeEnabled = isMobile`) and no open file covers it; on desktop the Files screen's own tree (`src/app/files/listing.ts`) lists.

## Waits on

The shared-ts sweep admitting `fileViewPaths` and `fileViewEntries` (both blocked by `localeCompare` in `sortNodes`). Until then the caller passes its own functions; `src/app/files/listing.ts` already sorts with its own `byKindThenName` and finds folders on screen with `foldersOnScreen`.

## Tests

`tests/ported/components/views/files/view/useFileDirectory.test.tsx` (app `useFileDirectory-app.tsx`) ports `useFileDirectory.test.tsx`: the hook hosted by `useHook` on an iOS app with a manual clock lists nothing over 16 s while an open file covers the tree, and lists exactly the folders on screen once the file is closed. `expandedFoldersOnScreen` is a fixed answer there (`/repo/a`, `/repo/a/x`, what packages/ui's function gives for the same expanded paths), since the real one is not admitted; the test checks what the hook lists, not the helper. Not run here.

## Importers in packages/ui

Called by `components/views/FilesView.tsx` (unit `files-view`; in NSH the Files screen calls it for `FilesViewBindings.treeRows.fileDirectory` and `tree.fileDirectory`). Read as a type by `renderFileTreePanel`, `useFileImageNavigation`, `useFileOpening`, `useFileOperations`, `useFileTreeRendering`, `useFileUploads`.
