# TakeOverWorktreeItem

## Lifted props

- `operatorChildrenInWorktree?: readonly Session[]` is the result of `useOperatorChildrenInWorktree(path)` in the React unit. The host holds the worktree's children while the item is mounted (`sync/session-children-window.ts`), reads the active records (`stores/useGlobalSessionsStore.ts`), then applies `sessionsInWorktree` (`lib/worktrees/worktreeUse.ts`) and `isOperatorChildSession` (`lib/sessionOperatorChild.ts`). An absent or empty result hides the item. The React unit does not use the hold's loading or error status for display; already-held records can still produce an item.
- `takeOverSessions?: (sessions: readonly Session[]) => Promise<readonly string[]>` is the `sync/session-take-over.ts` action with the directory resolver bound by the caller (`resolveGlobalSessionDirectory(session) ?? session.directory ?? null`). It returns the failed IDs, including partial failures. The unit shows the existing translated error toast once for a nonempty result. Without the action there is no operation to run.

## Item slot

`Item` keeps the React slot contract (`className`, `onClick`, `children`). The host maps `onClick` to the menu item's `onSelect`. The menu owns the `menuitem` role, the name from the label, disabling and skipping items, highlighting with the keyboard or pointer, and dismissing on activation or Escape. The reference uses the real dropdown item. The desktop menu's SVG selector reduces the default `h-4 w-4` glyph to 14 points; mobile's `me-1 size-4` remains 16 points with a logical end margin.

The unit has no colocated React tests. The behavior tests cover its own menu visibility, labels, slot activation and failure reporting.

## packages/nsh/harness/Harness.tsx

```tsx
import { TakeOverWorktreeItemFixture } from "./fixtures/take-over-worktree-item";
  ["take-over-worktree-item", TakeOverWorktreeItemFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { TakeOverWorktreeItemFixture } from "./take-over-worktree-item";
  ["take-over-worktree-item", TakeOverWorktreeItemFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/works/TakeOverWorktreeItem.tsx": {
      "module": "src/ui/take-over-worktree-item.tsx",
      "exports": {
        "TakeOverWorktreeItem": "TakeOverWorktreeItem"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "user",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_user from "./user.svg";
  "user": icon_user,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| TakeOverWorktreeItem | `packages/ui/src/components/session/sidebar/works/TakeOverWorktreeItem.tsx` | `src/ui/take-over-worktree-item.tsx`: the item is absent without eligible sessions, labels one or many sessions, and reports a failed takeover with the shared error toast | The caller supplies the held, filtered sessions and directory-aware takeover until the worktree and session sync modules are available in NSH. The web-only `data-worktree-take-over` marker has no native consumer. |
```
