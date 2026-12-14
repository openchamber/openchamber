## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionReviewHintRowFixture } from "./fixtures/session-review-hint-row";
  ["session-review-hint-row", SessionReviewHintRowFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SessionReviewHintRowFixture } from "./fixtures/session-review-hint-row";
  ["session-review-hint-row", SessionReviewHintRowFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/SessionReviewHintRow.tsx": {
      "module": "src/ui/session-review-hint-row.tsx",
      "exports": {
        "SessionReviewHintRow": "SessionReviewHintRow"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Session review hint row | `packages/ui/src/components/chat/SessionReviewHintRow.tsx` | `src/ui/session-review-hint-row.tsx`: current idle-session review offer, AI Review and whole-working-tree Walkthrough actions, and their tooltips | The caller supplies live session data and the walkthrough target action. The shared native button has no pointer-down focus prevention equivalent. |
```

## Lifted props

- `session` and `status` supply the directory-scoped values of `useSession` and `useSessionStatus` from `@/sync/sync-context`. With no session there is no offer. Missing status counts as idle.
- `requestWalkthroughTarget` supplies `requestTarget` from `@/stores/useWalkthroughStore`. When supplied, it receives the whole-working-tree target before the UI store opens Walkthrough. Without it, the row can still open Walkthrough through the UI store.

## Needs from other units

- The native `Button` does not expose a way to keep the composer's focus on a pointer press. The native button uses its platform's default pointer focus behavior.

The shared registries already contain `file-edit`, `sessionWorkMetadata`, `useUIStore`, and the theme tokens this row uses.
