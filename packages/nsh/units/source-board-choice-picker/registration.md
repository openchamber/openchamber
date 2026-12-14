# Source board choice picker

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SourceBoardChoicePickerFixture } from "./fixtures/source-board-choice-picker";

  ["source-board-choice-picker", SourceBoardChoicePickerFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SourceBoardChoicePickerFixture } from "./fixtures/source-board-choice-picker";

  ["source-board-choice-picker", SourceBoardChoicePickerFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sourceBoard/SourceBoardChoicePicker.tsx": {
      "module": "src/ui/source-board-choice-picker.tsx",
      "exports": {
        "SourceBoardChoicePicker": "SourceBoardChoicePicker"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "pencil",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_pencil from "./pencil.svg";

  "pencil": icon_pencil,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Source board choice picker | `packages/ui/src/components/sourceBoard/SourceBoardChoicePicker.tsx` | `src/ui/source-board-choice-picker.tsx`: searchable popover and sheet, immediate single choice, apply multiple choices on dismissal | The landed sheet row only renders a plain label, and the landed button does not expose popup accessibility metadata. Loading and empty states use polite live regions because NSH has no `status` role. No direct React tests target this component. |
```

## Lifted props

None. The picker keeps React's `loadChoices`, `selected`, `selectedChoices` and `onCommit` contract. Filtering imports the admitted `lib/search/fuzzySearch.ts`. The native input reports IME composition directly.

## Needs from other units

- `mobile-sheet-list`: `MobileSheetRow` needs a content slot independent of its accessible label to draw React's avatars, label chips, and other rich choice content. The port gives the existing row the choice's plain label. `MobileSheetSearch` puts its test ID on the wrapper and leaves the input's role to the native text field.
- `button`: `Button` needs `hasPopup` and `expanded` accessibility state for a dialog trigger. The port uses its named, disabled-aware button as it is.
- `command`: the landed `Command` does not export `CommandInput`, `CommandItem`, or `CommandList`, and cannot render loading, error and empty states inside the list or control the selected option. The desktop picker composes native input, list and option views directly with the ported overlay scroller.

## Fixture states

The default gallery shows the closed triggers and one open desktop list in a separate column. To capture another state on its own, pass its full state ID as the React page's `?state=` or hash, and as `host.params.state` to the NSH harness. IDs ending in `-open` open on mount. For `-narrow-open`, use viewport width 220 to exercise the viewport-based popup cap.

Desktop focus starts in search, and the highlighted option remains distinct from the checked choices. Arrow keys and Ctrl+N/P move through the list, Home and End jump, Enter picks, and Escape, Tab or a press outside dismiss the popover. The sheet leaves focus where the platform puts it when opened; its search filters and its rows, close button and backdrop use normal native presses. The direct React module has no tests; the neighboring reviewer and container tests exercise their callers, which this unit does not port.
