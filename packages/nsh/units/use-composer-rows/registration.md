# Composer rows hook

## `packages/nsh/harness/Harness.tsx`

```tsx
import { UseComposerRowsFixture } from "./fixtures/use-composer-rows";
  ["use-composer-rows", UseComposerRowsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { UseComposerRowsFixture } from "./use-composer-rows";
  ["use-composer-rows", UseComposerRowsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/composer/input/useComposerRows.tsx": {
      "module": "src/ui/use-composer-rows.tsx",
      "exports": {
        "useComposerRows": "useComposerRows"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Composer rows hook | `components/chat/composer/input/useComposerRows.tsx` | `src/ui/use-composer-rows.tsx` | The host supplies live worktree setup and suggestion results. Each row's own component renders its content. |
```

## Lifted props

- `worktreeSetupPending`: `useWorktreeBootstrapPending`, resolved for the active composer directory by the caller. The default is no pending setup.
- `sessionSuggestion`: the result of the session assist selector used by `SessionSuggestionChip`. The child receives no suggestion by default; it should preserve its own dismiss and visibility handling.
- `editorState.composerRef`: only the common `focus()` handle is used by the hook, so it works with the native editor ref. The native translation runtime supplies `t()` directly.

## Needs from other units

- `SessionSuggestionChip`, `MobileModelButton` and `ComposerStatusStrip` expose test IDs for the interaction runner. The suggestion ID belongs on the Apply button.
- The hook uses the three native mobile buttons directly. React's `memoComposerControls` adds only React memoization and has no native equivalent.
- The hook passes the normalized scope and callbacks to the queue, review, watch, background shells, extension wait, goal, context and note units. Several child-specific stores are unavailable on this branch; the fixture covers the row-selection logic while their full contents are exercised in the respective units.
- No React test is adjacent to this hook. The native tests cover the delayed row and cancellation, agent and suggestion visibility, exact draft text, and the routed mobile action.
