## `packages/nsh/harness/Harness.tsx`

```tsx
import { WorktreeBranchDisplayFixture } from "./fixtures/worktree-branch-display";
  ["worktree-branch-display", WorktreeBranchDisplayFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { WorktreeBranchDisplayFixture } from "./worktree-branch-display";
  ["worktree-branch-display", WorktreeBranchDisplayFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/WorktreeBranchDisplay.tsx": {
      "module": "src/ui/worktree-branch-display.tsx",
      "exports": {
        "WorktreeBranchDisplay": "WorktreeBranchDisplay"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "edit",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_edit from "./edit.svg";
  "edit": icon_edit,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Worktree branch display | `views/git/WorktreeBranchDisplay.tsx` | `src/ui/worktree-branch-display.tsx` | NSH has no HTML form. The save press and the native input's submit event share the rename action. |
```

## Lifted props

None. The port uses the admitted `@/components/views/git/branchName` sanitizer. `defaultEditing` lets a caller open the editor with the current branch already in the field; it defaults to closed.

## Needs from other units

The landed `action-toolbar` unit has no `ButtonTooltip` export. This port uses the shared `Tooltip` with the same bottom placement, offset, and hover delay.

## Fixture coverage

Both fixtures use the Arabic catalog. The React fixture enters the initial editor states through the component's rename button. The interaction steps clear an invalid draft and hold a rename request open to capture the empty and saving states.
