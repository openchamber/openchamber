# components/layout/sidebarFilesTree/useFileTreeToggle.ts

NSH port: `src/ported/components/layout/sidebarFilesTree/useFileTreeToggle.ts`. Same export and return fields, plus `clearSlidingRowPaths`; one new parameter, `disclosure`.

## Replaced

| React | NSH |
|---|---|
| `useFileTreeDisclosure(treeListRef, { onSettled: clearSlidingRowPaths })` inside the hook, animating the list's DOM rows | new parameter `disclosure`: NSH's `createFileTreeDisclosure` (`src/ui/file-tree-disclosure.tsx`, the port of `useFileTreeDisclosure`), made by the tree component, which owns its signals and cleanup. The component passes `onSettled: () => clearSlidingRowPaths()` from this hook's result, so sliding rows are released when the motion ends, as React's `onSettled` |
| `treeListRef: RefObject<HTMLUListElement>`; `querySelectorAll('[data-tree-disclosure-path]')` for the mounted rows | `RefObject<FileTreeListHandle>` from the ported `useVirtualFileTree`; `mountedRowPaths()` lists the drawn rows' disclosure paths in the same form (a node's path, an error row's folder with a slash) |

The expanded check from `useFilesViewTabsStore`, the sliding rows (those drawn after the folder, none when closing), the toggle inside the motion's commit and the directory load after it are React's code unchanged.

## Depends on

- `src/ui/file-tree-disclosure.tsx` (type only here; the tree component creates it).
- `./useVirtualFileTree` (ported beside it) for `FileTreeListHandle`.
- `useFilesViewTabsStore`, `treePaths.normalizePath`: packages/ui's own.

## Not ported

Nothing in this module itself; the motion and its reduced-motion and 1.5 s pending limits are the disclosure's.

## Tests

packages/ui has no test for this module (`useFileTreeDisclosure`'s tests cover the motion, and the NSH disclosure has its own).

## Importers

- `components/layout/SidebarFilesTree.tsx`.
