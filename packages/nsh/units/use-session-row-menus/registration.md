# use-session-row-menus registration

### packages/nsh/harness/Harness.tsx

```ts
import { UseSessionRowMenusFixture } from "./fixtures/use-session-row-menus";
  ["use-session-row-menus", UseSessionRowMenusFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UseSessionRowMenusFixture } from "./use-session-row-menus";
  ["use-session-row-menus", UseSessionRowMenusFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/useSessionRowMenus.tsx": {
      "module": "src/ui/use-session-row-menus.tsx",
      "exports": {
        "useSessionRowMenus": "useSessionRowMenus"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| use-session-row-menus | `components/session/sidebar/sessions/useSessionRowMenus.tsx` | `src/ui/use-session-row-menus.tsx` | Coordinates overflow and context actions. Keeps a row mounted through the exit when Rename is queued and releases the shared menu key on close. The row supplies the NSH menus and associates each close callback with its trigger. |
```

## Lifted props

- `descendants`: the result of `collectNodeDescendantSessions`; defaults to an empty list.
- `menuSupport`: the native action menu's worktree and folder listings, shortcuts and external open actions. Without the supplied listings the corresponding submenus use their empty state.
- `sessionExport`: optional owner for the export request and its dialog. It defaults to the native `useSessionMarkdownExport`.

## Needs from other units

- `session-actions-menu-items` and `session-menu-slots` provide named items and disabled states. `move-session-dialog` owns focus and the move request. `use-session-markdown-export` owns preparing and saving the export.
- The row wires its menu's `onClose` to `handleMenuOpenChangeComplete(false, kind)` so the closing menu cannot release another menu's key. The NSH menus have no `finalFocus` prop in this base. The row can consult `restoreMenuFocus` when that API lands. Rename starts after close and the editor takes focus.
- Both fixtures cover the shared and local context menu states. The current tests check Rename, Escape, archive, restore and delete; submenu actions and keyboard focus restoration still need integrated verification.
