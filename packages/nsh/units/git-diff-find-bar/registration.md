## packages/nsh/harness/Harness.tsx

```tsx
import { GitDiffFindBarFixture } from "./fixtures/git-diff-find-bar";
  ["git-diff-find-bar", GitDiffFindBarFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { GitDiffFindBarFixture } from "./git-diff-find-bar";
  ["git-diff-find-bar", GitDiffFindBarFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/GitDiffFindBar.tsx": {
      "module": "src/ui/git-diff-find-bar.tsx",
      "exports": {
        "GitDiffFindBar": "GitDiffFindBar"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Git diff find bar | `packages/ui/src/components/views/git/GitDiffFindBar.tsx` | `src/ui/git-diff-find-bar.tsx` | Search execution stays with the caller of `useDiffFind`. The wrapper takes its `find` result and delegates rendering and input to `DiffFindBar`. There are no wrapper-specific React tests. |
```

## Lifted props

- `find?: UseDiffFindResult` carries the result of `@/components/views/diffFind/useDiffFind`. The React wrapper already receives `find` from its caller. An absent result renders no bar, as a closed search does.

## Needs from other units

- `diff-find-bar` supplies `DiffFindBar` with the React props and its absolutely positioned root. Its optional `testID` identifies the root; the fixtures and replay use the same prefix for `-input`, `-count`, `-previous`, `-next`, `-close`, `-warning`, and each button's `-tooltip`. `-warning` mounts only when `failedCount > 0`. The count exposes the localized live label, including while it has no visible text.
- `DiffFindBar` owns input focus on mount, focus and selection on a positive changed `focusNonce`, Enter and Shift+Enter on the input even when navigation buttons are disabled, Escape on the input, disabled navigation buttons, and the 3 command tooltips. Tab reaches the input and the enabled buttons in order; keyboard activation of a button calls its action once. The wrapper forwards these behaviors.

The React fixture tags the actual controls and adopts their tooltip portals under the capture root. Both fixtures use French so the long translated labels exercise the narrow frame. The RTL frame also uses an Arabic query. The headless driver does not keep the text selection; the native-only selection assertion checks that typing after a refocus replaces the query.
