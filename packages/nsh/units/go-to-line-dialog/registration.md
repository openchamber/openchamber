# go-to-line-dialog registration

### packages/nsh/harness/Harness.tsx

```ts
import { GoToLineDialogFixture } from "./fixtures/go-to-line-dialog";
  ["go-to-line-dialog", GoToLineDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { GoToLineDialogFixture } from "./go-to-line-dialog";
  ["go-to-line-dialog", GoToLineDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/GoToLineDialog.tsx": {
      "module": "src/ui/go-to-line-dialog.tsx",
      "exports": {
        "GoToLineDialog": "GoToLineDialog"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| go-to-line-dialog | `components/views/GoToLineDialog.tsx` | `src/ui/go-to-line-dialog.tsx` | `viewRef` holds NSH's `EditorRef` (`nsh/base`) instead of CodeMirror's `EditorView`: the cursor and the line lengths are read once per opening (`selections()`, `value()`, both async), so the helper is empty until they arrive; moving the cursor is `setSelections` plus `revealPosition(…, true)`. Not ported: closing on a pointer press outside the panel (React listens on `document`; NSH has no press-outside for a view that is not an `Overlay`, and closing on focus-out would close every other open dialog as soon as one takes the focus), the `data-go-to-line-toggle` exception that goes with it, and `data-editor-overlay`. `type="number"`, `min`, `step` and `inputMode="numeric"` and selecting the field's text on open wait on the Input unit; the field is remounted with `autoFocus` on each opening instead of `focus()`. The panel's `w-[min(32rem,calc(100%-1.5rem))]` is `start-3 end-3 max-w-[32rem]`, and its `color-mix(var(--surface-elevated) 94%, transparent)` is `bg-surface-elevated/94`. React has no tests of this component. |
```

## Lifted props

None. `viewRef` is React's prop with NSH's editor handle in it.

## Needs from other units

- input: `Input` takes no `type`, `min`, `step` or `inputMode` (React's field is `type="number"` with a numeric keyboard), and has no handle to `focus()` and `select()` its text; React focuses the field and selects its text each time the dialog opens.
- input: `Input` cannot take React's `border-edge` field border; the port keeps the Input's own edges.
