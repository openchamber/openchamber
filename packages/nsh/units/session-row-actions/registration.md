# session-row-actions registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionRowActionsFixture } from "./fixtures/session-row-actions";
  ["session-row-actions", SessionRowActionsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionRowActionsFixture } from "./session-row-actions";
  ["session-row-actions", SessionRowActionsFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/session/sidebar/sessions/SessionRowActions.tsx": {
      "module": "src/ui/session-row-actions.tsx",
      "exports": {
        "SessionRowActions": "SessionRowActions"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SessionRowActions | `components/session/sidebar/sessions/SessionRowActions.tsx` → `src/ui/session-row-actions.tsx` | `layout` is React's `resolveSessionRowActionLayout` result (its module is not shared; the caller resolves it); its `inset-e-*` classes map to `end-*` points at padding scale 1, and its `group-hover` reveal classes are used as given (the row is the `group`). Vertical centering is `inset-y-0` instead of `top-1/2 -translate-y-1/2`. The trigger and buttons' pointer/mouse-down `stopPropagation` handlers have no counterpart (a press in NSH does not reach the row). `pointer-fine:hidden` hides the menu button unless actions always show, except on phones and tablets. The landed `DropdownMenu` has no `onOpenChangeComplete`: it is called right after `onMenuOpenChange`. |
```

## Lifted props

- `archiveShortcut?: string`: `lib/shortcuts` (`formatShortcutForDisplay(getEffectiveShortcutCombo('archive_current_session', useUIStore.shortcutOverrides))`). Absent: no shortcut in the archive tooltip.
- `openSessionInEditor?: (sessionId, title) => void`: `RuntimeAPIContext`'s `vscode.executeCommand('openchamber.openSessionInEditor', …)`.

## Needs from other units

- `quick-session-action`: `QuickSessionAction` with React's props; its `onArchive`/`onDelete` are called without an event here, and `onPointerDown`/`onMouseDown` get no-ops.
- `dropdown-menu`: `onOpenChangeComplete`.

## Interactions

`interactions.json` hovers the hover-only row to reveal its actions.
