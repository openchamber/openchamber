# Git empty state registration

## packages/nsh/harness/Harness.tsx

```ts
import { GitEmptyStateFixture } from "./fixtures/git-empty-state";
  ["git-empty-state", GitEmptyStateFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GitEmptyStateFixture } from "./git-empty-state";
  ["git-empty-state", GitEmptyStateFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/GitEmptyState.tsx": {
      "module": "src/ui/git-empty-state.tsx",
      "exports": {
        "GitEmptyState": "GitEmptyState"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "archive-stack",
  "git-commit",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_archive_stack from "./archive-stack.svg";
import icon_git_commit from "./git-commit.svg";
  "archive-stack": icon_archive_stack,
  "git-commit": icon_git_commit,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Git empty state | `packages/ui/src/components/views/git/GitEmptyState.tsx` | `src/ui/git-empty-state.tsx` | The caller supplies the optional clean line from `useGitCleanLine`; its locale catalog and calendar selection are outside the admitted NSH modules. |
```

## Lifted props

- `description?: string | null` carries the resolved line from `components/views/git/useGitCleanLine.ts`. When it's absent or `null`, NSH shows `gitView.empty.cleanDescription`, the same fallback React uses before its locale's clean-line catalog loads.

## Needs from other units

- The landed `Button` has no SVG-aware padding or keyboard focus fill. This call site uses the original 8 px icon-button padding and the outline hover token for keyboard focus.

The layout fixture uses the Arabic translation context before the clean-line catalog is loaded, so React's own fallback stays stable across runs. The behavior test separately supplies a resolved clean line. The action is absent when there is no callback; React has no disabled button in this state.
