# hook: components/views/files/view/useFileSearch

Port: `src/ported/components/views/files/view/useFileSearch.tsx`. Source only, not run.

## Replaced

- `searchInputRef: RefObject<HTMLInputElement>` becomes `RefObject<InputRef | null>`; the file tree's search unit sets it from its `Input`'s `ref` (React's consumers call `focus()` on it, which `InputRef` has).
- Nothing else: the 200 ms debounce (`useDebouncedValue`, timers NSH has), the 150-result `useFileSearchStore.searchFiles` call with hidden/gitignore options, the gitignored filter, the mapping to `FileNode`, the cancelled-run guard and the failure path that clears results are React's code.

## Depends on

`@/hooks/useDebouncedValue` (hosted unchanged by `tests/window/seam.test.tsx`), `@/components/views/files/view/fileViewPaths` and `fileViewEntries` are not in `shared-modules.json` and need the shared-ts sweep. `@/stores/useFileSearchStore` runs through the state binding like the other stores; whether it reaches a hot module is for the import checker's allowance pass.

## Tests

React has none for this module. A hosted test (type, wait 200 ms, see the store's answer mapped; a stale answer after a new query dropped) belongs with the file tree search unit's test.

## Importers in packages/ui

`components/views/FilesView.tsx`, `components/views/files/view/useFileOpening.tsx`, `renderFileTreePanel.tsx`.
