# hook: components/views/files/view/useFileFreshness

Port: `src/ported/components/views/files/view/useFileFreshness.tsx`. Source only, not run. Runs under `useHook`.

## Replaced

- `document.hidden` and the `visibilitychange` listener become NSH's `lifecycle()`. A poll is skipped while `untracked(lifecycle) === "background"`, where React skipped it while `document.hidden`. The hook reads `lifecycle()` while it renders, so under `useHook` the app coming back renders it again, and an effect then calls the poll of the file on screen (kept in a ref by the polling effect, cleared by its cleanup), which is when React's listener polled.
- `window.setInterval` and `window.clearInterval` are the global `setInterval` and `clearInterval`, the same timers.
- `isFilePathMoveInFlight` (`lib/filePathMoves`), `watchFileOnScreen` (`lib/watchedFiles`, Capacitor and the OpenCode client in its graph) and `normalizePath` (`fileViewPaths`) are not admitted and come in a new argument, `modules: FileFreshnessModules`, typed from packages/ui's declarations. As arguments they sit in the dependency lists; module functions never change identity.
- `useI18n` was a value import used only as a type and is now `import type`. `useFileDocument`, `useFileDraft`, `useFileSaving`, `useFileScope`, `useFileTabs` are types from their ports; `useFileDiagram` is packages/ui's type.
- Admitted as in React: `fileContentPoller`, `fileStatChange`, `lib/fileContentInvalidation`, `lib/api/files-errors`, `lib/toolHelpers`, `getRuntimeKey` (aliased to `src/state/runtime-switch.ts`).
- Everything else is React's code: a stat poll every 2 s (30 s once the server watches the file), content compared for files up to 200 kB and reloaded only without unsaved text, a missing file shown as missing, a reload on a content invalidation for the shown file.

## What is real in NSH

The polling, the reload and the missing-file state, with `fileSaving` from the port of `useFileSaving`. `watchFileOnScreen` is what moves the poll to 30 s; a caller without it can pass a function that returns `{ watching: Promise.resolve(false), stop() {} }`, which keeps the 2 s poll.

## Waits on

The shared-ts sweep admitting `lib/watchedFiles`, `lib/filePathMoves` and `fileViewPaths`.

## Tests

packages/ui has no test of this hook alone; `unsavedText.test.tsx` mounts it with the other files view hooks (including a watcher notice during a save) and is not ported (see `hook-components-views-files-view-use-file-saving`).

## Importers in packages/ui

Called by `components/views/FilesView.tsx` (unit `files-view`; in NSH the Files screen calls it beside `FilesViewBindings`). Read as a type by `useArtifactPreview`.
