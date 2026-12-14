# hook: components/views/files/view/useFileOperations

Port: `src/ported/components/views/files/view/useFileOperations.tsx`. Source only, not run.

## Replaced

- `toast` from `@/components/ui` (sonner, JSX) becomes `src/ui/toast.ts`'s `toast`, NSH's toast queue with the same `success` and `error` calls (an error toast gets the copy action there, as packages/ui's wrapper gives it).
- `dialogInputRef: RefObject<HTMLInputElement>` becomes `RefObject<InputRef | null>`; the create/rename dialog unit sets it from its `Input`'s `ref`.
- `handleDialogSubmit(e?: React.FormEvent)` takes an optional `{ preventDefault?() }`: an NSH dialog submits without a form event; React only called `preventDefault` on it.
- `useRuntimeAPIs` and `useI18n` were imported only for their types and are now `import type`, so the module loads neither.
- Everything else is React's code unchanged: the single in-flight submit (`submittingRef`), create file/folder, rename through `moveWorkspacePath`, delete with the open tabs, drafts and selection cleared, every toast and failure path.

## Depends on

`@/components/views/files/view/fileViewPaths`, `@/components/views/files/moveWorkspacePath` and `@/lib/fileDrafts` are not in `shared-modules.json` yet and need the shared-ts sweep (`moveWorkspacePath` reaches `@/lib/filePathMoves` and `@/stores/useUIStore`, which is known). `@/components/views/files/createWorkspaceFile` is shared.

## Tests

Not ported: `useFileOperations.test.tsx` ("New File sends one create per submit while it is pending") hosts the hook with happy-dom's `createRoot` and `act`. The logic it checks, the `submittingRef` guard, is React's unchanged here; running it in NSH needs a hosted `useHook` app with a pending `files.createFile` and two submits in one press, which belongs with the file tree dialog unit's test.

## Importers in packages/ui

`components/views/FilesView.tsx`, `components/views/files/view/renderFileTreePanel.tsx`, `useFileTreeRendering.tsx`.
