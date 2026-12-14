# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionSidebarFolderItemFixture } from "./fixtures/session-sidebar-folder-item";
  ["session-sidebar-folder-item", SessionSidebarFolderItemFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionSidebarFolderItemFixture } from "./session-sidebar-folder-item";
  ["session-sidebar-folder-item", SessionSidebarFolderItemFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/folders/SessionSidebarFolderItem.tsx": {
      "module": "src/ui/session-sidebar-folder-item.tsx",
      "exports": {
        "SessionSidebarFolderItem": "SessionSidebarFolderItem"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Session sidebar folder item | `packages/ui/src/components/session/sidebar/folders/SessionSidebarFolderItem.tsx` | `src/ui/session-sidebar-folder-item.tsx` | The caller supplies the collapsed activity result while the React activity hook is outside the shared module list. The row, its controls and its tooltip come from `session-folder-item`. |
```

## Lifted props

- `collapsedActivityState` is the result of `useCollapsedSessionActivityState` in `packages/ui/src/components/session/sidebar/sessions/collapsedActivityState.ts`. The caller resolves the activity for `activityNodes`. Omission means no badge; expanded folders and archive buckets always pass `null` to the row.

## Needs from other units

- `session-folder-item` must export `SessionFolderItem` with its React prop names, native `children` and `subFolderItems`, and a native `droppableRef`. It owns the row's layout, collapsed badge, press handling, hover and focus, tooltip, and controlled and local rename. There is no second row implementation in the wrapper.
- The fixtures use `testID` on the folder root. Under that ID, the interaction targets have suffixes `-toggle` (header, including the non-expandable case), `-title`, `-tooltip`, `-new`, `-rename`, `-delete`, `-rename-input`, `-rename-save`, and `-rename-cancel`. The activity label belongs to its badge inside the root.

## Control contract

- The expandable header is named “Expand folder {folderName}” or “Collapse folder {folderName}”. A click toggles and blurs; Tab focuses it and Enter or Space toggles without blurring. A non-expandable or renaming header has no button role or tab stop.
- Keyboard-visible focus or hover reveals the named New session, Rename and Delete buttons. On the archive row only Delete archived sessions is available. These actions never toggle the header.
- Rename focuses the textbox. Enter or the check button submits the trimmed draft; Escape or the close button discards it. React's icon-only save and cancel buttons have no accessible names. The name tooltip opens on hover; long-press timing and touch handling belong to the row's tooltip.
