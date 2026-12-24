# draft-branch-picker: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { DraftBranchPickerFixture } from "./fixtures/draft-branch-picker";
```

```tsx
  ["draft-branch-picker", DraftBranchPickerFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { DraftBranchPickerFixture } from "./draft-branch-picker";
```

```ts
  ["draft-branch-picker", DraftBranchPickerFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/DraftBranchPicker.tsx": {
      "module": "src/ui/draft-branch-picker.tsx",
      "exports": {
        "DraftBranchPicker": "DraftBranchPicker"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "instance",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_instance from "./instance.svg";
```

```ts
  "instance": icon_instance,
```

`src/ui/icons/instance.svg` is committed (the same icon `session-timeline-row-body` registers; add it once).

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| draft-branch-picker | `components/chat/composer/ui/DraftBranchPicker.tsx` | `src/ui/draft-branch-picker.tsx` | The native popover reports its side, which places the search next to the trigger when it opens upward. The search owns arrow keys, Ctrl+N/P and Enter only while focused and outside composition. The native list window follows selection and keeps long lists bounded. It scrolls a highlighted row only when it is not fully shown, to the nearer edge, as React's `align: "auto"`. `List` reuses a cell for another item, so `ListCell` draws whatever item its cell holds now. The panel is built once and only the list follows the query, so the search field survives typing. The search takes the focus a frame after opening, because a popup that closes at that moment gives the focus to its own trigger. Escape returns focus to the composer or trigger; creation buttons keep their own focus and press behavior. The DOM popup container, glass redraw guard and `aria-activedescendant` have native equivalents in the overlay, renderer and selected row. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `isIntegrateCheckout` | `findIntegrateCheckout(directory)` (`lib/worktrees/integrateCheckouts.ts`) | `false`: an unknown selected directory is listed |

## Needs from other units

- `machine-target-items` (not written yet): `WorktreeCreateActions` with React's props (`className` as `class`) and its `CreateMachineWorktree` type.
