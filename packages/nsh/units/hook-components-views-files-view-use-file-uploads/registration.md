# hook: components/views/files/view/useFileUploads

Port: `src/ported/components/views/files/view/useFileUploads.tsx`. Source only, not run.

## Replaced

- React's hook wraps packages/ui's `useFileTreeUpload` (React, JSX, the conflict dialog). NSH already has that unit's port, `src/ui/use-file-tree-upload.tsx`, built on signals: it creates state and a `cleanup` when it is called. So this port is an NSH setup function, not a hook for `useHook`: the component that owns the Files view calls it once while it sets up, as the Files screen calls `useFileTreeUpload` (`src/app/files/index.tsx`). Called inside `useHook` it would create a new upload unit on every render.
- Its arguments are read when used, so the caller passes live objects: `scope` with a `root` getter, `fileDirectory` with a `refreshDirectory` that forwards to the current `useFileDirectory` result.
- React's `useFileTreeUpload` took the files API from `useRuntimeAPIs()`; NSH's takes `uploadFile`, so the port gains `files: Partial<Pick<FilesAPI, "uploadFile">>` (the caller passes `getRegisteredRuntimeAPIs().files`) and an optional `testID` for the dialog.
- The return value keeps React's names: `canUpload` and `isUploading` are getters over NSH's unit (`isUploading` is `uploadingDirectory !== null`, as in React), `pickFiles` opens NSH's file picker (`Picker.pickFiles`) and returns its promise where React returned nothing, `uploadElements` is the conflict dialog as an NSH element, which `FilesViewBindings.uploadElements` takes.

## What is real in NSH

All of it: picking files, uploading with up to three at once, the replace-or-skip dialog on name conflicts, failures reported by toast, the folder refreshed after an upload. It needs `files.uploadFile`; without it `canUpload` is false.

## Not ported

Nothing waits on an admission.

## Tests

packages/ui has no test of this hook; NSH's `useFileTreeUpload` is the file tree upload unit's to test.

## Importers in packages/ui

Called by `components/views/FilesView.tsx` (unit `files-view`; in NSH the Files screen calls it for `FilesViewBindings.treeRows.uploads`, `tree.uploads` and `uploadElements`). Read as a type by `renderFileTreePanel`, `useFileTreeRendering`.
