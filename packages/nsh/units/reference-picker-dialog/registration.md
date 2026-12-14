# Reference picker dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReferencePickerDialogFixture, referencePickerDialogFixtures } from "./fixtures/reference-picker-dialog";
  ["reference-picker-dialog", ReferencePickerDialogFixture],
  ...referencePickerDialogFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReferencePickerDialogFixture, referencePickerDialogFixtures } from "./reference-picker-dialog";
  ["reference-picker-dialog", ReferencePickerDialogFixture],
  ...referencePickerDialogFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/references/ReferencePickerDialog.tsx": {
      "module": "src/ui/reference-picker-dialog.tsx",
      "exports": {
        "ReferencePickerDialog": "ReferencePickerDialog"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "linear",
  "record-circle",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_linear from "./linear.svg";
import icon_record_circle from "./record-circle.svg";
  "linear": icon_linear,
  "record-circle": icon_record_circle,
```

## packages/nsh/DOCUMENTATION.md

```md
| Reference picker dialog | `references/ReferencePickerDialog.tsx` | `src/ui/reference-picker-dialog.tsx`: desktop split and mobile preview, single and multi-selection, diff payload, confirmation and partial retry | The caller supplies the resolved reference browser, including previews and its navigation handlers. |
```

## Lifted props

- `browser` supplies the result of `useReferenceBrowser`, including reference items, details, repository and tracker data, filters and handlers. Without a browser result, the dialog shows the initial loading browser.
- `onRetainedItemsChange` hands the checked items to the browser as `retainedItems`. A partial attach failure publishes only the failed choices. On dismissal the browser owner drops the retained items with the dialog.

## Dependencies and controls

- `reference-browser` renders the tabs, filters, search and results. Its search receives the native key event with `key`, `shiftKey` and `preventDefault`; desktop autofocus goes to the named textbox. Arrow keys move the highlight, Shift+Enter toggles in multiselect, and Enter confirms checked items or the highlight. Search, list rows, Retry and Open settings forward the fixture IDs used in the capture.
- `reference-preview` renders actual tracker and repository details, and its `Also send the diff` checkbox forwards the preview's `-diff` test ID. It is keyboard-toggleable with Space.
- On mobile, pressing a result opens preview; Back restores the list and its scroll offset. Select or Unselect toggles the preview item and updates the selected count. A separate scroll view is used because the mobile panel does not expose a content ref. The two branches use the same confirmation callback and target rules as React.
- Attach and Choose are buttons. They are disabled with no eligible selection and during confirmation. Cancel, Escape or the shell close button dismiss the dialog; opening settings dismisses and opens Integrations. The dialog and sheet units own focus and dismissal.
- The desktop description is exposed through the dialog's accessibility description instead of a visually hidden text node.
