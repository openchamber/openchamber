# hook: components/views/files/view/useFileSaving

Port: `src/ported/components/views/files/view/useFileSaving.tsx` (`useFileSaving`, beside `useFileDraft`). Source only, not run. Runs under `useHook`.

## Replaced

- `toast` from `@/components/ui` (sonner) becomes `src/ui/toast.ts`'s `toast`, NSH's toast queue with the same `error(message, { id })`.
- `canvasState` is typed from NSH's `useFileCanvasState` (`src/ui/use-file-canvas.tsx`), the canvas state that exists in NSH: plain `{ current }` refs and setters with the same names and the same `FileCanvasHandle` (`getContent("save")`, `markSaved`).
- Imports that `shared-modules.json` does not admit come in a new argument, `modules: FileSavingModules`, typed from packages/ui's declarations: `normalizePath`, `isPathWithinRoot`, `getDisplayPath` (`fileViewPaths`, calls `localeCompare`), `opensInFileCanvas` (`fileViewKinds`, needs cases), `fileEncodingSaveErrorMessage` and `fileEncodingToastId` (`fileEncodingSaveError`, needs cases), `runtimeFetch` (`lib/runtime-fetch`, Capacitor and sonner in its graph), `isFilePathMoveInFlight` (`lib/filePathMoves`) and the draft functions `discardFileDrafts`, `fileDraftKey`, `keepFileDraft`, `listFileDrafts`, `queueFileWrite`, `readFileDraft` (`lib/fileDrafts`), both reaching `lib/desktop.ts`, `sessionEvents` (`lib/sessionEvents`, failed the QuickJS run), `syncScheduledTaskLoops` (`lib/scheduledTasksApi`, reaches `lib/desktop.ts`) and the `useFileDraftAutoSaver` hook (needs cases). Being arguments, they now sit in the hooks' dependency lists; module functions never change identity, so nothing reruns that React does not rerun.
- The read error body of the `runtimeFetch` fallback is parsed with a zod schema (`{ error?: string }`) instead of a type assertion, as the anti-slop rules ask; a body without a string `error` falls back to `filesView.error.readFileFailed`, as before.
- `saveDraft` compares `activeFileLoadIdRef` before and after the write. If another file was loaded meanwhile, it leaves that file's text and stat alone and only drops the saved file's kept draft. The same file opened again with the same kept draft still counts as loaded, or it would stay unsaved. React sets them, so after Discard during a slow save the next file can show the saved file's text.
- Admitted modules are imported as in React: `fileStatChange`, `fileEditorContent`, `fileCanvas` (`EMPTY_CANVAS_READ`), `lib/api/files-api`, `lib/api/files-errors`, `lib/fileEditorAutosave`, `lib/toolHelpers`, `stores/useProjectsStore`, `stores/useUIStore`.
- Everything else is React's code: reads through `files.readFile` with the outside-workspace option, the stat check that drops open tabs that are gone, `isDirty`, `editDraft` keeping and dropping per-file drafts, `saveDraft` with its refusal of binary and truncated-race saves, canvas saves as bytes or text, git refresh and loop sync after a write, `saveKeptDraft` through the write queue, Auto-save after 1500 ms of quiet and the "saved" flash for 2000 ms, `saveNow`.

## What is real in NSH

With `files` from `getRegisteredRuntimeAPIs().files` (packages/web's API, which has `readFile`, `statFile`, `writeFile` and `uploadFile`), reading, saving and Auto-save are real once the caller passes the modules. The `runtimeFetch` path runs only when `files.readFile` is missing, which packages/web's API never is.

## Waits on

- The shared-ts sweep admitting `fileViewPaths`, `fileViewKinds`, `fileEncodingSaveError`, `lib/fileDrafts`, `lib/filePathMoves`, `lib/sessionEvents`, `lib/scheduledTasksApi`, `hooks/useFileDraftAutoSaver` (and `lib/runtime-fetch` for the fallback). Until then the caller has nothing admitted to pass for the draft store and the move registry: unsaved text across file switches, the close prompt and Auto-save of drafts left behind need `lib/fileDrafts` itself, since a stand-in would not be the store the rest of packages/ui reads.

## Tests

Not ported: `unsavedText.test.tsx` mounts `useFileTabs`, `useFileDocument`, `useFileDraft`, `useFileSaving`, `useFileOpening`, `useFileClosing`, `useFileFreshness` and `useFilePreviewModes` together against `useFilesViewTabsStore`, `lib/fileDrafts` and `lib/watchedFiles`, and asserts on those stores. An NSH test may not import them until they are admitted (`check-imports`), and the same suite on stand-ins would test the stand-ins. It belongs in `tests/ported/components/views/files/view/` as a `useHook` app once the three are admitted.

## Importers in packages/ui

Called by `components/views/FilesView.tsx` (unit `files-view`; in NSH the Files screen calls it for `FilesViewBindings`: `toolbar.fileSaving`, `canvas.fileSaving`, `source(...).fileSaving`, `assets.fileSaving`). Read as a type by `buildFileSourceActions`, `renderFileContent`, `renderFileDiscardDialog`, `renderFileSaveStatus`, `renderFileSourceEditor`, `useArtifactPreview`, `useFileAssets`, `useFileCanvas`, `useFileClosing`, `useFileComments`, `useFileFreshness`, `useFileKeybinds`, `useFileKinds`, `useFileNavigation`, `useFileOpening`, `useFilePreviewModes`, `useFilePreviewRendering`, `useFileSaveButtons`, `useFileToolbar`.
