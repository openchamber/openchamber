# scheduled-task-target-picker registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ScheduledTaskTargetPickerFixture } from "./fixtures/scheduled-task-target-picker";
```

```tsx
  ["scheduled-task-target-picker", ScheduledTaskTargetPickerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ScheduledTaskTargetPickerFixture } from "./scheduled-task-target-picker";
```

```ts
  ["scheduled-task-target-picker", ScheduledTaskTargetPickerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/ScheduledTaskTargetPicker.tsx": {
      "module": "src/ui/scheduled-task-target-picker.tsx",
      "exports": {
        "ScheduledTaskTargetPicker": "ScheduledTaskTargetPicker"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Scheduled task target picker | `session/ScheduledTaskTargetPicker.tsx` | `src/ui/scheduled-task-target-picker.tsx`: raised trigger, desktop command list and mobile sheet, translated statuses and subagent labels, query reset on open, keyboard navigation and selection | The host supplies `targetResults` from the unadmitted results and ordering modules. NSH exposes a popup flag without menu/dialog kinds. The ported Command draws the keep-typing hint below the scroller and the ported MobileSheetRow draws the subagent detail inline. See the unit registration for dependency gaps and the React test mapping. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `targetResults` (`(query) => { selected, rows, more }`) | `scheduledTaskTargetResults` (`components/session/scheduledTaskTargetResults.ts`), already ordered using `compareSessionsByLifecycleOrder` (`@/sync/session-ordering`) with `useSessionPinnedStore` (`@/stores/useSessionPinnedStore`) and `useSessionOrderingStore`. The caller closes over its live inputs. The picker reads it only while open. If omitted, the result has no selected row, rows or keep-typing hint. The trigger still resolves the value against `known`, and load and query still determine the status. |

## Controls and React test mapping

| Control | React behavior | NSH assertion |
|---|---|---|
| Desktop trigger | Enabled button named by its session title, ID or placeholder. Mouse, Enter, Space and the menu arrow keys open it. Search takes focus and Escape returns focus to the trigger. | Trigger role, name and expanded state; keyboard opening, typing without refocusing, Escape with a query and keyboard reopening. |
| Desktop search and options | Enabled cmdk combobox and listbox options. Hover and arrow keys change the highlight; Ctrl+N/P also work by physical key. Enter or a press chooses the highlighted or pressed row. An empty list offers no selection. | Listbox and option roles, names, no disabled options, highlight IDs after each Ctrl+N/P step, and callback ID and count after Return. Separate tests check arrows, hover, clicking and no selection on an empty list. |
| Phone trigger and close | Enabled trigger opens a titled dialog without focusing search. Close button is enabled and named by `dialog.common.actions.close`. Close, backdrop or Escape dismiss without choosing. | Trigger role, name and collapsed state, dialog role and name, close button name and enabled state, close and Escape without a callback. |
| Phone search and rows | Enabled textbox named by the search key. Enter in search does not select a row. Enabled row buttons take their name from their content and a press reports their session ID. | Search role, name and enabled state, no callback on Enter in search, row button role and name, and callback ID and count after a row press. |

The two trigger tests in `ScheduledTaskTargetPicker.test.tsx` map to the desktop and phone control assertions. The non-Latin Ctrl+N/P test maps to checking each highlight in sequence and the final callback ID; NSH's keymap matches physical shortcuts across layouts, and the test driver cannot supply a separate key and code.

## Needs from other units

- `mobile-sheet-list`: `MobileSheetRow` needs stacked children or a description prop. The current `meta` draws the subagent detail inline and the row's accessible name includes only `label`.
- `command`: needs content inside the list for the keep-typing hint, and a way to omit the empty slot when all results are hidden subagents. The picker clips the blank slot in that state. Matching cmdk's accessibility also needs a combobox search input, separate list and search names, and a current option independent of the keyboard highlight. The wrapper does not expose composition state to suppress navigation and Escape during IME input.
- NSH accessibility represents `hasPopup` as a boolean. The trigger sets it in both modes; the accessibility test driver does not expose it or the distinction between React's `"menu"` and `"dialog"`.
