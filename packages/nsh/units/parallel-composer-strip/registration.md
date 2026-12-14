# parallel-composer-strip: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ParallelComposerStripFixture } from "./fixtures/parallel-composer-strip";
```

```tsx
  ["parallel-composer-strip", ParallelComposerStripFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ParallelComposerStripFixture } from "./parallel-composer-strip";
```

```ts
  ["parallel-composer-strip", ParallelComposerStripFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/composer/parallel/ParallelComposerStrip.tsx": {
      "module": "src/ui/parallel-composer-strip.tsx",
      "exports": {
        "ParallelComposerStrip": "ParallelComposerStrip"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| parallel-composer-strip | `components/chat/composer/parallel/ParallelComposerStrip.tsx` | `src/ui/parallel-composer-strip.tsx` | `parallel` is `useParallelComposer`'s value, unchanged. The space target, the repository check and the setup-command lookup are lifted (below); the two effects (turn isolation off outside a repository, fill setup commands once isolation needs them) are NSH `effect`s. The settings dialog's `md:grid-cols-2` is two wrapping columns at least 280 pt wide; its `sr-only` description is the dialog's `accessibilityDescription`; `aria-disabled` on the judge row is `accessibilityState.disabled` with `pointer-events-none`. `var(--primary-base)` and `var(--interactive-border-hover)` are tokens. `dir="ltr"` on the setup field is not ported (the field keeps its text's direction). |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `spaceTarget` | `useActiveSpaceTarget()` (`lib/spaces/space-model-offer.ts`), passed on to `ModelMultiSelect` | none |
| `inSpace` | `useSpaceModelOffer(spaceTarget) !== null` (same module) | `false` |
| `isGitRepository` | `useBranchOptions(project?.path ?? null).isGitRepository` (`components/multirun/BranchSelector.tsx`) | `null`: unknown, isolation stays as the user set it |
| `branchOptions`, `rootBranch` | `useBranchOptions(project?.path ?? null)` and `getRootBranch` (`lib/worktrees/worktreeStatus.ts`), passed on to the dialog's `BranchSelector` | no branches: the base branch select stays disabled |
| `resolveSetupCommands` | `resolveWorktreeSetupCommands(project)` (`lib/sharedTrustConfirmation.ts`) | setup commands stay unresolved (`null`) |

## Fixture notes

Each state has its own project (`/work/<state id>`), so the React fixture can give each one the repository answer NSH gets as `isGitRepository`: it writes `isGitRepo` for that directory into `useGitStore`, which `useBranchOptions` reads. `parallel-not-repo-isolated` (isolation on, not a repository) is where the effect turns isolation off; `parallel-setup-pending` (isolation on, no setup commands yet) is where the setup commands are looked up. The React fixture tags the settings button, exit, each chip's plus and minus, each tab's remove, and the open dialog with its Done button under the ids NSH uses (the dialog takes the id of the strip whose settings button was clicked).

## Needs from other units

- Not written yet, used with React's names and props (`className` as `class`, `aria-label` as `ariaLabel`): `multirun-branch-selector` (`BranchSelector`), `model-multi-select` (`ModelMultiSelect`, `ModelSelectionWithId`; `addButtonClassName` as `addButtonClass`), `model-effort-menu` (`ModelEffortMenu`), `settings-section` (`SettingsRadioGroup`, `SettingsRadioOption`, plus `testID`).
