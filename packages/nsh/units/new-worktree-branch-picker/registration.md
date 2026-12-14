# new-worktree-branch-picker registration

## packages/nsh/harness/Harness.tsx

```tsx
import { NewWorktreeBranchPickerFixture } from "./fixtures/new-worktree-branch-picker";
```

```tsx
  ["new-worktree-branch-picker", NewWorktreeBranchPickerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { NewWorktreeBranchPickerFixture } from "./new-worktree-branch-picker";
```

```ts
  ["new-worktree-branch-picker", NewWorktreeBranchPickerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/NewWorktreeBranchPicker.tsx": {
      "module": "src/ui/new-worktree-branch-picker.tsx",
      "exports": {
        "NewWorktreeBranchPicker": "NewWorktreeBranchPicker"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| New worktree branch picker | `session/NewWorktreeBranchPicker.tsx` | `src/ui/new-worktree-branch-picker.tsx`: `NewWorktreeBranchPicker` and `PickedBranch`; grouped, ranked search with loading, empty and no-match messages, a desktop dropdown with search focus and a phone sheet with a current row. The popup follows trigger width with a 256 pt minimum and a 384 pt height cap. The phone list grows in 200-row increments. | The desktop command uses NSH's viewport virtualization; its current API has no end-of-list callback for React's exact 200-row window. The desktop command has no composition signal for guarding Escape. See the keyboard contract and test mapping in this unit's `registration.md`. |
```

## Lifted props

None.

## Needs from other units

- `command`: expose list-end visibility and scroll reset if the picker should match React's exact 200/400/453 desktop windows. The native command already mounts rows by viewport and can scroll and search through the full list.
- `command`: expose the native search input's composition state to the Escape handler, and separate the search input's role and name from the listbox's label. React's input is a combobox with a translated placeholder; cmdk calls its listbox `Suggestions`. The native port uses the translated search label for the shared command.
- `command`: allow caller styling for the group heading and the item row. The shared command supplies their geometry and highlight fill, including its own heading typography and scroll gutters.

## Interaction contract

| Control | React behavior |
|---|---|
| Desktop trigger | Button named by the current value or translated placeholder. Tab reaches enabled triggers only. A press, Enter or Space opens the menu and focuses search. Escape dismisses the menu and restores keyboard focus to the trigger. |
| Desktop search and options | Typing keeps focus in the combobox and shows ranked matches. ArrowDown, ArrowUp, Ctrl+N/P and Ctrl+J/K move the highlight. Alt+arrows jump between groups. Home, End and Meta+arrows move to the first or last option. Hover highlights an option. Enter or a press chooses an enabled option by its branch label. Escape clears search and closes, except during IME composition. |
| Phone trigger and close | The enabled trigger opens a dialog named by its title. The close button uses `dialog.common.actions.close`. Close, backdrop or Escape dismisses the sheet. |
| Phone search and rows | The named textbox waits for explicit focus. Sections are named groups; branches are buttons named by their label. The chosen row is current. Activating a row passes its value and label and closes the sheet. |

The translated RTL fixture uses `#branch-rtl` in React and `state=branch-rtl` in the NSH harness. All interaction cases use the same branch inputs and real controls as the closed layout fixture.

## React test mapping

| `NewWorktreeBranchPicker.desktop.behavior.test.tsx` | NSH assertion |
|---|---|
| Phone list grows at the end | Rows 196 and 396 mark the first and second windows, rows 197 and 397 stay out until growth, and selecting row 449 returns its `remotes/` value and display label. |
| Desktop list is bounded, grows and resets on search | The final row starts offscreen, becomes visible by scrolling, and is the visible search result with the exact callback value and label. The native desktop command owns the viewport window. |
| Arrow and Ctrl+N/P navigation | The highlight moves from `feature/one` to `feature/two` and back, the query is unchanged, and Enter returns the exact selected value and label once. |
| Search holds focus at opening | Typing a key without focusing a field changes the query after pointer and keyboard opening. |
| Escape closes while search is focused | Escape dismisses the popup without selecting, and Enter reopens from the restored trigger focus with an empty query. |
| Escape during IME composition | The shared native command needs to expose composition state before the picker can guard the Escape handler. |
