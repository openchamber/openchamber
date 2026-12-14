# Archived worktree row

## packages/nsh/harness/Harness.tsx

```tsx
import { ArchivedWorktreeRowFixture } from "./fixtures/archived-worktree-row";
  ["archived-worktree-row", ArchivedWorktreeRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ArchivedWorktreeRowFixture } from "./archived-worktree-row";
  ["archived-worktree-row", ArchivedWorktreeRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/archive/ArchivedWorktreeRow.tsx": {
      "module": "src/ui/archived-worktree-row.tsx",
      "exports": {
        "ArchivedWorktreeRow": "ArchivedWorktreeRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "inbox-unarchive",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_inbox_unarchive from "./inbox-unarchive.svg";
  "inbox-unarchive": icon_inbox_unarchive,
```

## packages/nsh/DOCUMENTATION.md

```md
| Archived worktree row | `packages/ui/src/components/views/archive/ArchivedWorktreeRow.tsx` | `src/ui/archived-worktree-row.tsx`: desktop and touch actions, busy spinner, and desktop Delete hint | The platform's tooltip shows the desktop path in place of HTML `title`. Native taps have no browser `touch-action` or form semantics. There is no colocated React test. |
```

## Lifted props

- `archivedWorktreeLabel`: result of `archivedWorktreeLabel(archive)` in `@/lib/worktrees/worktreeArchive`. Without a supplied result, the row uses the first nonempty value among the title, branch, last path segment, and path.
- `sessionDateLabel`: result of `formatSessionDateLabel(archive.archivedAt)` in `@/components/session/sidebar/utils`. Without a supplied result, the row formats elapsed time for today, the localized label for yesterday, or a calendar date for older archives.

## Controls

| Control | Role and name | Input and focus |
|---|---|---|
| Restore | Button, `sessions.archive.worktree.restoreAria` with the archive label | Click, tap, Enter, or Space calls `onRestore` once. Tab reaches it before Delete. Keyboard focus takes the hover fill. Busy disables it, skips it in Tab order, and replaces the icon with a spinner. |
| Delete, desktop | Button, `sessions.archive.worktree.deleteAria` with the archive label | Row hover or keyboard focus reveals it. Hovering Delete or tabbing to it opens the hint; Escape closes the hint and keeps focus. Click, Enter, or Space calls `onDelete` once. A touch hold shows the hint without invoking Delete. Busy disables it and skips it in Tab order. |
| Delete, touch | Button, `sessions.archive.worktree.deleteAria` with the archive label | Stays visible with no hint. Click, tap, Enter, or Space calls `onDelete` once. Tab moves here from Restore, and skips it while busy. |

The hover and keyboard states drive the original React tooltip through its trigger in `interactions.json`.
