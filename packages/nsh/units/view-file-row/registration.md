# view-file-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ViewFileRowFixture } from "./fixtures/view-file-row";
```

```tsx
  ["view-file-row", ViewFileRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ViewFileRowFixture } from "./view-file-row";
```

```ts
  ["view-file-row", ViewFileRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/view/FileRow.tsx": {
      "module": "src/ui/view-file-row.tsx",
      "exports": {
        "FileRow": "FileRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Each line goes in sorted position:

```json
  "download",
  "edit",
  "file-add",
  "file-copy-2",
  "folder-received",
  "link",
  "more-2-fill",
  "upload-2",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_download from "./download.svg";
import icon_edit from "./edit.svg";
import icon_file_add from "./file-add.svg";
import icon_file_copy_2 from "./file-copy-2.svg";
import icon_folder_received from "./folder-received.svg";
import icon_link from "./link.svg";
import icon_more_2_fill from "./more-2-fill.svg";
import icon_upload_2 from "./upload-2.svg";
```

```ts
  "download": icon_download,
  "edit": icon_edit,
  "file-add": icon_file_add,
  "file-copy-2": icon_file_copy_2,
  "folder-received": icon_folder_received,
  "link": icon_link,
  "more-2-fill": icon_more_2_fill,
  "upload-2": icon_upload_2,
```

The SVG files (written by `node tools/icons.mjs`) are committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| FileRow (files view) | `packages/ui/src/components/views/files/view/FileRow.tsx` | `src/ui/view-file-row.tsx` | The row's sticky end fill and its scroll fade (`oc-file-tree-row-end`, `--oc-file-tree-row-fill`) are the `file-tree-row-parts` unit's; the touch menu cell paints the row's fill as a class (`bg-interactive-selection`, `group-hover:bg-interactive-hover`). `pointer-fine:hidden` is the phone and tablet idiom: on desktops the more-actions button is not mounted. `min-width: max-content` of the row is a name that never shrinks (`shrink-0 grow whitespace-nowrap`). The copy actions write through NSH `Clipboard.writeText`, the reveal label follows `platform.os` as `getRevealLabelKey` follows the browser's platform, and the download error's `console.error` is not ported. `data-row-tooltip` and `onCloseAutoFocus` have no NSH counterpart: the dropdown closes through `onOpenChange`. The React module has no tests of its own. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `guestActionsWhere` | `guestActionsWhere` (`lib/guests/actions.ts`, not admitted) | no guest actions in the menus |
| `runGuestAction` | `runGuestAction` (`lib/guests/run-action.ts`, not admitted) | a guest action does nothing |
| `getDisplayPath` | `getDisplayPath` (`components/views/files/view/fileViewPaths.ts`, not admitted) | "Copy relative path" copies the full path, React's fallback for an empty relative path |
| `desktopLocalOrigin` | `isDesktopLocalOriginActive()` (`lib/desktop.ts`, not admitted) | `false`: no "Open in default app" |
| `openDesktopPath` | `openDesktopPath` (`lib/desktop.ts`, not admitted) | nothing opens |

## Fixture

Each state is a row with its own props; the menus' open paths are per-row signals (React state in the React fixture). The context menu and the touch dropdown are not opened in a state: their popups are the `context-menu` and `dropdown-menu` units', and the protocol has no right-click step.

## Needs from other units

- `file-tree-row-parts`: `FileTreeIndentGuides`, `FileTreeChevron`, `FileTreeFileMarkers`, `FileTreeFolderBadge`, `FileTreeRowEnd` (with `class`).
- `file-type-icon`: `FileTypeIcon` with `filePath`, `extension`, `class`.
- `guest-rail-icon`: `GuestIcon` with `icon`, `iconSrc`, `class`.

## Fix pass

- Both fixtures now keep each row's state: a press on a folder flips `isExpanded`, a press on a file makes it active and open, so the press and key interactions compare a real change.
- New states in both fixtures: `view-file-row-browser-client` ("Download", no reveal), `view-file-row-mobile` (`isMobile`: no context menu on right click) and `view-file-row-folder-read-only` (a folder without menu actions, with a badge).
- The NSH fixture passes `desktopLocalOrigin` from the `desktop` host parameter and an `openDesktopPath` probe, so "Open in default app" is tested.
- interactions.json: presses on folders and files (also RTL and mobile), Return and Space on a focused row, hover on the active row.
- Behavior test: the file and folder context menus (items present and absent, each item's callback with the path, the right-click path reported), browser download label, no menu on mobile or without actions, the desktop "Open in default app", Escape clearing the path, Return/Space, the row state after presses; the layout comparison must compare at least one node.
