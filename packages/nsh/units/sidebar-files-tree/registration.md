# Sidebar files tree registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SidebarFilesTreeFixture } from "./fixtures/sidebar-files-tree";
  ["sidebar-files-tree", SidebarFilesTreeFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SidebarFilesTreeFixture } from "./sidebar-files-tree";
  ["sidebar-files-tree", SidebarFilesTreeFixture],
```

### packages/nsh/ui-units.json

```json
    "components/layout/SidebarFilesTree.tsx": {
      "module": "src/ui/sidebar-files-tree.tsx",
      "exports": {
        "SidebarFilesTree": "SidebarFilesTree"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| sidebar-files-tree | `components/layout/SidebarFilesTree.tsx` | `src/ui/sidebar-files-tree.tsx` | The draft space determines the listing directory. The panel directory stays the one where the user opened the file tree. While the draft space is preparing, no listing is requested. The port composes the field, toolbar, rows, results, indicators and dialogs. The listing, search, drag, and dialog hooks are passed in. The port still needs virtual row measurement, disclosure animation and native root drag events before it matches the React tree. |
```

## Lifted props

- `panelDirectory`, `draftSpace`, `runtimeKey`, and `root`: `useEffectiveDirectory`, `useDraftRemoteTarget`, the Git store's runtime key, and `treePaths.normalizePath`. The admitted `panelContentDirectory` selects the directory to list. An absent draft space lists the panel directory.
- `listingOf`, `expandedPaths`, `selectedPath`, `onToggleDirectory`, and `onCollapseAll`: `useFileTreeListing`, `useFilesViewTabsStore`, and `useFileTreeToggle`. An absent listing behaves like a pending directory read.
- `nameSearch`, `contentSearch`, and `onSearchChange`: the results of `useFileNameSearch` and `useFileContentSearch`, and the file search field's debounced query, mode and regex flag. The caller owns request cancellation and includes the `useDirectoryShowHidden` preference.
- `opening`: `useFileTreeOpening` with the listing and panel directories supplied separately. `openContextFilePaths` is the set of normalized paths from the panel's open file tabs.
- `marks`, `dialogs`, `upload`, `dragDrop`, `dropTargetLabel`, and `moveDropTargetLabel`: `useFileTreeGitMarks`, `useFileTreeDialogs`, `useFileTreeUpload`, `useFileTreeDragDrop`, and the labels from `treePaths.getDropTargetLabel`. An absent upload or move input leaves its actions and indicators unavailable.
- `files` defaults to the admitted runtime registry. `isBrowserClient`, `isForeignDisk`, `showGitignored`, `setShowGitignored`, and `guestActions` come from the platform, location traits, files view preferences, and guest surfaces. `guestActionsWhere` and `runGuestAction` connect the row's guest actions. `desktopLocalOriginActive` and `openDesktopPath` (`lib/desktop`) reach each row's "Open in default app".

## Notes on the port

- Without `opening` the tree opens files itself, as React's `useFileTreeOpening` does, and reports a failed open with React's `toastContextFileOpenFailure` texts through this app's toast.
- A folder's rows clip open and closed while the rows after them slide (React's `useFileTreeToggle` disclosure), through `createFileTreeDisclosure`.
- In-tree moves are a pointer gesture on the pressed row, where React drags the row with HTML5 drag. `dragDrop.moveTargetFor` says where a move over a row lands; without it the gesture finds no target. `dragDrop.reading` (a drop's background read) holds the tree's upload slot.
- The toolbar and the create/rename/delete dialog get the test IDs `<testID>-toolbar` and `<testID>-dialog`.

## Controls and outstanding coverage

- The folder and file rows are named buttons. Enter and Space use normal button activation, with focus on the row. File double-click pins the open file. The row unit implements these controls.
- The search input retains focus on typing. Search mode, regex, clear, toolbar actions, context menus, error retries, and dialog controls belong to their respective units. Integration of each of their keyboard, focus, disabled and accessibility cases is still outstanding.
- The fixture drives the original space preparation transition in React and passes the matching draft target into NSH. The behavior assertion checks the actual directory passed to the listing and open handlers, and which panel received the file.
- Content search, upload, drag and CRUD dialog states still need matching top-level fixture coverage. `writer-check` does not exercise runtime layout or dependencies.

## Needs from other units

`file-tree-search-field` must expose its input test ID; `file-tree-toolbar` must accept `onShowGitignoredChange`; `file-tree-crud-dialog`, `file-tree-drop-indicator`, `file-tree-error-row`, `file-tree-fallback-list`, `file-tree-move-dialog`, and `sidebar-files-tree-file-row` supply the controls. The upload result comes from `use-file-tree-upload` when wired by the caller.
