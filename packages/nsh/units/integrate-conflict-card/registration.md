## `packages/nsh/harness/Harness.tsx`

```tsx
import { IntegrateConflictCardFixture } from "./fixtures/integrate-conflict-card";
  ["integrate-conflict-card", IntegrateConflictCardFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { IntegrateConflictCardFixture } from "./integrate-conflict-card";
  ["integrate-conflict-card", IntegrateConflictCardFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/IntegrateConflictCard.tsx": {
      "module": "src/ui/integrate-conflict-card.tsx",
      "exports": {
        "IntegrateConflictCard": "IntegrateConflictCard"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "sparkling",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_sparkling from "./sparkling.svg";
  "sparkling": icon_sparkling,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Integrate conflict card | `packages/ui/src/components/views/git/IntegrateConflictCard.tsx` | `src/ui/integrate-conflict-card.tsx` | Git transport, machine path conversion, magic prompts, project resolution fallbacks, checkout registration and composer writes are supplied by the host. |
```

## Lifted props

| Prop | Source and default |
|---|---|
| `abortIntegrate`, `continueIntegrate`, `listIntegrateConflicts` | `lib/git/integrateWorktreeCommits.ts`. Without a callback, the card reports the existing action or prompt-load error. |
| `machinePathOf` | `lib/locations/location.ts`. The resolver requires this callback to avoid sending a routed path to the agent as a machine-local path. |
| `loadMagicPrompts` | `lib/magicPrompts.ts`. Without a callback, the card reports the existing prompt-load error. |
| `resolveProjectOfRepository` | `lib/projectResolution.ts`. The card checks for an exact registered project first. The callback provides the session-directory and repository-root fallbacks, in that order. |
| `recordIntegrateCheckout` | `lib/worktrees/worktreeManager.ts`. Optional worktree bookkeeping before opening the draft. |
| `formatDirectoryName` | `lib/utils.ts`. Without a formatter, the relocation toast uses the returned directory. |
| `setPendingInputText`, `setPendingSyntheticParts` | `sync/input-store.ts`. Both callbacks must be present for resolution in the current session. |
| `currentSessionId`, `openNewSessionDraft` | `sync/session-ui-store.ts`. Defaults read and write the shared store. The fixture supplies its own session selection and records the draft. |
| `acting` | The React card's local pending state. The default comes from the native card's own request. The fixture also renders an operation already in flight. |

The RTL fixture includes an Arabic server message for a conflict updated in another window. The no-active-session state is reached by opening the conflict draft, which clears the session selection.

The draft test checks the routed checkout and the machine-local paths handed to the draft owner. The harness records that handoff without starting config reads for the temporary worktree.
