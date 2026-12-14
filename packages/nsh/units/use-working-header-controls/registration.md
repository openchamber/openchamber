# use-working-header-controls registration

### packages/nsh/harness/Harness.tsx

```tsx
import { UseWorkingHeaderControlsFixture } from "./fixtures/use-working-header-controls";
```

```tsx
  ["use-working-header-controls", UseWorkingHeaderControlsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UseWorkingHeaderControlsFixture } from "./use-working-header-controls";
```

```ts
  ["use-working-header-controls", UseWorkingHeaderControlsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/git/useWorkingHeaderControls.tsx": {
      "module": "src/ui/use-working-header-controls.tsx",
      "exports": {
        "useGitHeaderActions": "useGitHeaderActions",
        "useWorkingHeaderControls": "useWorkingHeaderControls"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Working header controls | `views/git/useWorkingHeaderControls.tsx` | `src/ui/use-working-header-controls.tsx`: `useWorkingHeaderControls(options)` returns the working scope's `ChangeScopeSelector` (working, staged hidden, turn, branch when offered, commit) and the `DiffViewOptionsMenu`, both reading the options when they render; `useGitHeaderActions(sources)` maps the header's handlers onto the sources (fetch, pull, sync and publish through `runSyncAction`) | `useStableCallback`: an NSH component runs once, so the handlers it creates are already stable and read the current sources when called. `isVSCodeRuntime()` (`lib/desktop`, not shared) is always false in NSH: the commit option always shows |
```

## Lifted props

None.

## Needs from other units

- `change-scope-selector` (`./change-scope-selector`): `ChangeScopeSelector` with React's props (`scope`, the counts, `showCommitOption`, `showBranchOption`, `hideStagedOption`, `changeRequestTerm`, `onScopeChange`).
- `diff-view-options-menu` (`./diff-view-options-menu`): `DiffViewOptionsMenu` with React's props.

## Test ids and interactions

- The options take an optional `testID`; the scope selector's trigger is `<testID>-scope` (its rows `<testID>-scope-<option>`) and the view options trigger is `<testID>-options` (its items `<testID>-options-<item>`). The React fixture tags the same two triggers (the first button of each side of the header).
- `interactions.json` opens the scope menu and the view options menu by press and by keyboard (Enter on the focused trigger) and closes them with Escape, in the states whose menus differ (`no-turn` drops the branch option, `many` checks other items, `plain` has no unreviewed filter or expand control).
