# hook: components/views/files/view/useFileExternalActions

Port: `src/ported/components/views/files/view/useFileExternalActions.tsx` (`useFileExternalActions`, plus the `FileExternalActionsModules` type). Source only, not run.

## Replaced

- `toast` from `@/components/ui` (sonner) becomes `src/ui/toast.ts`'s `toast`, with the same `error` call.
- Modules not in `shared-modules.json` come in through the `modules` argument (`FileExternalActionsModules`), typed by the packages/ui exports and called where React calls them: `getParentDirectoryPath` (`fileViewPaths`), `openDesktopFileInApp` and `openDesktopPath` (`lib/desktop`), `traitsOf` (`lib/locations/traits`), and the `useOpenInAppsStore` store hook (its four selectors run on every render, as in React).
- `useRuntimeAPIs` and `useI18n` were imported only for their types and are now `import type`.
- Everything else is React's code unchanged: reveal is offered only when `files.revealPath` exists and the root is not on a foreign disk; reveal failures toast; opening in an app tries the app with the file, then the file with the app name, then its folder, and toasts when all fail.

## Waits on

- Opening a file in another app is a desktop shell function (`openDesktopFileInApp`, `openDesktopPath`: Electron IPC behind `hasDesktopInvoke`). Until NSH's desktop host gives those, the Files view can pass functions that answer `false`; then every attempt ends in React's "could not open" toast; the toolbar keeps the menu, as React does on web.
- The installed-apps list (`useOpenInAppsStore.loadInstalledApps`) reads the desktop shell as well; without it the list stays empty and only "Open in default app" shows (`src/ui/render-file-open-in-apps.tsx`).

## Not ported

Nothing.

## Tests

React has none, and the module is React's code with its unadmitted imports passed in.

## Importers in packages/ui

`components/views/FilesView.tsx`; as a type, `renderFileOpenInApps.tsx`, `useFileToolbar.tsx`, `useFileTreeRendering.tsx`. Units: `files-view`, `render-file-open-in-apps`, `use-file-toolbar`, `use-file-tree-rendering`.
