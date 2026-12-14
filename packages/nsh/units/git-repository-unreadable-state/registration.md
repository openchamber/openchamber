## `packages/nsh/harness/Harness.tsx`

```tsx
import { GitRepositoryUnreadableStateFixture } from "./fixtures/git-repository-unreadable-state";
  ["git-repository-unreadable-state", GitRepositoryUnreadableStateFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { GitRepositoryUnreadableStateFixture } from "./git-repository-unreadable-state";
  ["git-repository-unreadable-state", GitRepositoryUnreadableStateFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/GitRepositoryUnreadableState.tsx": {
      "module": "src/ui/git-repository-unreadable-state.tsx",
      "exports": {
        "GitRepositoryUnreadableState": "GitRepositoryUnreadableState"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Git repository unreadable state | `components/views/git/GitRepositoryUnreadableState.tsx` | `src/ui/git-repository-unreadable-state.tsx` | The host supplies the repository recheck with its Git API bound. Tab reaches Retry; `ScrollableOverlay` has no tab stop for an overflowing diagnostic. |
```

## Lifted props

- `recheckRepository?: (directory: string) => Promise<boolean>` replaces `@/stores/useGitStore`'s `recheckRepository` with `git` from `@/hooks/useRuntimeAPIs` already bound by the caller. Without it, the error state still renders and Retry makes no request.
- `retrying?: boolean` lets a caller render an already pending recheck. The component still disables Retry during requests it starts itself.

## Needs from other units

- `ScrollableOverlay` needs a keyboard tab stop on an overflowing viewport so users can focus and scroll long diagnostics without a pointer, as Chromium allows.
