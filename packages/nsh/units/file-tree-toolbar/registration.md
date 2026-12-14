# FileTreeToolbar registration

## packages/nsh/harness/Harness.tsx

```tsx
import { FileTreeToolbarFixture } from "./fixtures/file-tree-toolbar";
  ["file-tree-toolbar", FileTreeToolbarFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { FileTreeToolbarFixture } from "./file-tree-toolbar";
  ["file-tree-toolbar", FileTreeToolbarFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/sidebarFilesTree/FileTreeToolbar.tsx": {
      "module": "src/ui/file-tree-toolbar.tsx",
      "exports": {
        "FileTreeToolbar": "FileTreeToolbar"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "collapse-vertical",
  "file-add",
  "upload-2",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_collapse_vertical from "./collapse-vertical.svg";
import icon_file_add from "./file-add.svg";
import icon_upload_2 from "./upload-2.svg";
  "collapse-vertical": icon_collapse_vertical,
  "file-add": icon_file_add,
  "upload-2": icon_upload_2,
```

## packages/nsh/DOCUMENTATION.md

```md
| File tree toolbar | `layout/sidebarFilesTree/FileTreeToolbar.tsx` | `src/ui/file-tree-toolbar.tsx` on `ActionToolbar` and `DropdownMenuItem` | The host supplies gitignore preference changes because the React setter uses browser storage and settings persistence. The uploading glyph is static in both toolbars: React drops its animation class on menu triggers. |
```

## Lifted props

- `setFilesViewShowGitignored?: (value: boolean) => void` replaces `@/lib/filesViewShowGitignored`. The host applies and persists the requested value, then passes it back as `showGitignored`. The command leaves the controlled value unchanged when no setter is supplied.

## Needs from other units

- `ActionToolbar` fixes the More button's ID to `toolbar-more` and does not forward action IDs to More menu rows or tooltip IDs to the tooltip. The fixtures share that trigger ID within each state, the behavior test scopes it to the state, and the interaction script opens More with the keyboard. The behavior test finds More rows by accessible name and waits for the tooltip text.
- `ActionToolbar` owns both menus. Its More item labels use 12.5 px text where React uses 13.5 px, and it does not expose an initial open state. The open captures use actual trigger interactions.

The React fixture puts each real dropdown portal in its frame so the Add menu items remain in the correct direction and can be tagged. The German catalog supplies the longer labels. There is no React test of `FileTreeToolbar` beside the module.

Add and More are named buttons. Enter opens the focused menu, arrow keys move through enabled items, and Escape closes the menu and restores focus to its trigger. Add uses the selected directory for creation and the root for upload. Missing roots and active uploads leave Upload visible and disabled. More reflects the supplied gitignore preference and requests its opposite when selected.
