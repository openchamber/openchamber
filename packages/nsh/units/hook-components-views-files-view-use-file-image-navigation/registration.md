# hook: components/views/files/view/useFileImageNavigation

Port: `src/ported/components/views/files/view/useFileImageNavigation.tsx` (`useFileImageNavigation`, plus the pure `imageFolderOf`, `imageNeighborsIn` and the `FileImageNavigationModules` type). Tests: `tests/ported/components/views/files/view/useFileImageNavigation.test.ts`. Source only, not run.

## Replaced

- `getParentDirectoryPath` (`fileViewPaths`, not in `shared-modules.json`) comes in through the `modules` argument.
- The folder to read (`showsImage`, then the parent of a shown image while the view is visible) is `imageFolderOf`, and the arrows (`imageNeighborsOf` and the two `ImageNeighbor`s) are `imageNeighborsIn`: React's expressions as functions the test can call. Opening a neighbour is React's `openContextFile(panelRoot, path, { preview: true })`.
- `useRuntimeAPIs` was imported only for its type and is now `import type`. `ImageNeighbor` stays packages/ui's type.
- Everything else is React's code unchanged: one listing per scope, folder and selected file; the stale-scope check against `treeScopeRef`; `files.listDirectory` with the gitignore setting, else `opencodeClient.listLocalDirectory`; a failed read logs and keeps the old listing.

## Not ported

Nothing.

## Depends on

`useFileImageFullscreen` and `useFileKinds` types come from their ports in `src/ported`. `@/components/views/files/imageNeighbors` is shared; `@/lib/opencode/client` and `@/stores/useUIStore` are known.

## Tests

React's `useFileImageNavigation.test.tsx` hosts the hook with happy-dom and `act`, for two cases: an SVG kept as source in the docked view has no arrows; the full-window viewer steps on and off it. The ported test checks the same two through the pure steps (no folder read when docked on SVG source; the folder and both neighbours, and a neighbour's `open`, in full window), and that a hidden view or a non-image reads no folder. The async listing and its stale-scope guard are React's code and need the Files view hosted to run.

## Importers in packages/ui

`components/views/FilesView.tsx`. Units: `files-view` (its `imageNeighbors` go to the image preview and full-window viewer).
