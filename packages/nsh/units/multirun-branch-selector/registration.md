# multirun-branch-selector registration

## packages/nsh/harness/Harness.tsx

```tsx
import { BranchSelectorFixture } from "./fixtures/multirun-branch-selector";
  ["multirun-branch-selector", BranchSelectorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { BranchSelectorFixture } from "./multirun-branch-selector";
  ["multirun-branch-selector", BranchSelectorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/multirun/BranchSelector.tsx": {
      "module": "src/ui/multirun-branch-selector.tsx",
      "exports": {
        "BranchSelector": "BranchSelector",
        "useBranchOptions": "useBranchOptions"
      }
    },
```

The codemod also rewrote other entries of `ui-units.json` (ErrorResponseDetails, LongErrorText, PlainDiffFallback, ToolScrollableSection, ChangedPathLabel, and `components/views/git/BranchSelector.tsx` pointing at `src/ui/branch-selector.tsx`). They are not this unit's and are left out.

## packages/nsh/DOCUMENTATION.md

```md
| Multi-run branch selector | `multirun/BranchSelector.tsx` | `src/ui/multirun-branch-selector.tsx` uses `Select` for local and remote branches and keeps the raw value in the trigger. It uses the shared default-branch resolver with lifted Git options and the root branch. | `Select` still needs custom group labels, empty popup content, and Ctrl+N/P navigation. The loading trigger is disabled. `id` identifies the native trigger; there is no DOM label association. |
```

## Lifted props

- `branchOptions?: BranchSelectorState` is the result of React's `useBranchOptions`, which reads `@/stores/useGitStore` and `@/hooks/useRuntimeAPIs`. Supply the sorted local branches and sorted remote branches with `remotes/` removed. When absent, the branch list is empty, the repository is unknown, and the trigger is disabled.
- `rootBranch?: string | null | Promise<string | null>` is the result of `getRootBranch` in `@/lib/worktrees/worktreeStatus`. Pass the pending result if branches arrive before the root. When absent or rejected, the shared resolver tries `main`, `master`, then the first branch.

## Needs from other units

- `select` (`src/ui/select.tsx`): a group-label class or renderer for `font-semibold text-foreground`, and an `empty` slot for the "No branches found" status in an open, empty repository. React also has a loading row in the popup, but its loading trigger cannot open it. The shared primitive owns list navigation and needs to route Ctrl+N/P through its arrow navigation.
- The shared trigger accepts a test ID. `id` supplies that identifier unless `testID` is set. A native equivalent of an external DOM `<label for="…">` would also require support from the shared trigger.

## Fixture and behavior

The React fixture seeds the Git store and answers the root-branch lookup at the Git HTTP boundary. Both fixtures keep the controlled value fixed in the default-branch cases so the empty prompt or stale value remains visible during capture. Other cases accept the user's selection. The translated interaction switches the catalog in place. React's dialog container keeps popups inside the capture without moving focused nodes. The tagger follows the expanded trigger's `aria-controls` so it tags only the active list.

The trigger is a combobox named by its displayed value or placeholder. Tab skips disabled controls, including loading and unknown repositories. Enter, Space, a press, and ArrowDown open the listbox. Arrows move its highlight without selecting. The option name omits `remotes/`; committing a remote option sends the prefixed value once. Escape closes without changing the value and returns focus to the trigger. Hover highlights an option without choosing it. These paths are in `interactions.json` and the NSH behavior test. There are no React test files for this component or its hook.
