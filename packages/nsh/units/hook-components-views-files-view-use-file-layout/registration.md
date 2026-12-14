# hook: components/views/files/view/useFileLayout

Port: `src/ported/components/views/files/view/useFileLayout.tsx` (`useFileLayout`). Source only, not run.

## Replaced

Nothing. The hook is React state and a flag derived from `isMobile`, and runs under `useHook` as packages/ui wrote it. The port exists so the Files view and the other ported hooks import it from `src/ported` beside them, with React's export, arguments and return.

## Not ported

Nothing.

## Tests

React has none, and the hook has no logic beyond `useState` and `!isMobile`.

## Importers in packages/ui

`components/views/FilesView.tsx`; as a type, `useFileClosing.tsx` and `useFileOperations.tsx` (both ported, `setShowMobilePageContent`). Units: `files-view`.
