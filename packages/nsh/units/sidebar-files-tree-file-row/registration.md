# sidebar-files-tree-file-row registration

## packages/nsh/harness/Harness.tsx

```
import { MemoizedFileRowFixture } from "./fixtures/sidebar-files-tree-file-row";
  ["sidebar-files-tree-file-row", MemoizedFileRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { MemoizedFileRowFixture } from "./sidebar-files-tree-file-row";
  ["sidebar-files-tree-file-row", MemoizedFileRowFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "download",
  "edit",
  "file-add",
  "folder-received",
  "link",
  "more-2-fill",
  "upload-2",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_download from "./download.svg";
import icon_edit from "./edit.svg";
import icon_file_add from "./file-add.svg";
import icon_folder_received from "./folder-received.svg";
import icon_link from "./link.svg";
import icon_more_2_fill from "./more-2-fill.svg";
import icon_upload_2 from "./upload-2.svg";
  "download": icon_download,
  "edit": icon_edit,
  "file-add": icon_file_add,
  "folder-received": icon_folder_received,
  "link": icon_link,
  "more-2-fill": icon_more_2_fill,
  "upload-2": icon_upload_2,
```

## packages/nsh/ui-units.json

```json
    "components/layout/sidebarFilesTree/FileRow.tsx": {
      "module": "src/ui/sidebar-files-tree-file-row.tsx",
      "exports": {
        "MemoizedFileRow": "MemoizedFileRow"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Sidebar files tree row | `layout/sidebarFilesTree/FileRow.tsx`, `views/files/fileTreeRow.ts` (shared) | `src/ui/sidebar-files-tree-file-row.tsx` on the ported context and dropdown menus, button, tooltip, `file-tree-row-parts`, `file-type-icon`, `guest-rail-icon`: the row (folder toggles, file previews, a double click pins), active / drop-target / drag-source looks, git markers and folder badge, the context menu and, on touch devices, the "more" menu with rename, copy path, download, reveal, open in default app, guest actions, new file / folder, upload, delete | HTML drag and drop (drag to move, the micro-drag click recovery) has no NSH counterpart: the drag handlers are not ported and `onMoveDragChange`, `onSetMoveDropTarget`, `onMoveDrop` are not called by the row itself. Dropping external files works through the native `FileDropZone` around the row (`fileTreeDropZone`: 512 MiB a file, read in the background): `onSetDropTarget` follows the zone's own `onFileDragEnter`/`onFileDragLeave`, `onDropStart` tells the drop's id and folder before its files are read, and `onDropFiles` gets the zone's owned bytes (`FileTreeDropData`: `items`, `rejected`, `folders`) instead of a `DataTransfer`. The `oc-file-tree-row*` CSS (sticky end lane with a fade, the `--oc-file-tree-row-fill` custom properties) is not ported; the state classes drop their `[--…]` parts. The `title` tooltip on the name is not ported. `React.memo` is not needed: `MemoizedFileRow` is the component. The "more" lane shows on phones and tablets, as `pointer-fine:hidden` hides it in a mouse browser |
```

## Lifted props

- `guestActionsWhere?: (entries, "file") => GuestActionEntry[]` — `lib/guests/actions.ts` (not admitted). Absent: no guest actions in the menus.
- `runGuestAction?: (entry, request) => void` — `lib/guests/run-action.ts` (not admitted). Absent: a guest action does nothing.
- `getRevealLabelKey?: () => RevealLabelKey` — `getRevealLabelKey` of `lib/utils.ts` (not admitted). Absent: "Open in File Manager".
- `desktopLocalOriginActive?: boolean`, `openDesktopPath?: (path) => Promise<boolean>` — `lib/desktop.ts`. Absent: no "Open in default app".
- Copy path uses NSH's `Clipboard.writeText` for `lib/clipboard.ts`'s `copyTextToClipboard`.

## Needs from other units

- `file-tree-row-parts` (not written yet): `FileTreeIndentGuides`, `FileTreeChevron`, `FileTreeFileMarkers`, `FileTreeFolderBadge`, `FileTreeRowEnd` (`class`, children) with React's props.
- `file-type-icon` (W5, not written yet): `FileTypeIcon` (`filePath`, `extension`, `class`).
- `guest-rail-icon` (not written yet): `GuestIcon` (`icon`, `iconSrc`, `class`).
- `context-menu`: a way to open it from the keyboard on a trigger whose focus is in a child (React's row button gets the context menu event; NSH binds Shift+F10 on the trigger view itself).

## Fix pass

- Both fixtures now keep each row's state: a press on a folder flips `isExpanded`, a press on a file makes it active and open, so the press and key interactions compare a real change.
- New states in both fixtures: `sidebar-files-tree-file-row-browser-client` (full permissions in a browser: "Download", no reveal) and `sidebar-files-tree-file-row-folder-read-only` (a folder without menu actions, with a badge).
- `getRevealLabelKey` absent now gives React's answer from React's input, the platform: Finder on macOS, File Explorer on Windows, the file manager elsewhere (it was always the file manager).
- interactions.json: presses on folders and files, Return and Space on a focused row, hover on the active and drop-target rows, a press in RTL.
- Behavior test: the file and folder context menus (items present and absent, each item's callback with the path), browser download label, no menu on a read-only folder, the desktop "Open in default app", Escape, Return/Space on a focused row; the layout comparison must compare at least one node.
- Not tested: the double press pin, as `nsh/test` has no double press (`PressOptions` has only `position`); the unit reads `event.clickCount === 2`.
- Still open: opening the context menu with Shift+F10 from the focused row button (see Needs), so it is not in interactions.json.
