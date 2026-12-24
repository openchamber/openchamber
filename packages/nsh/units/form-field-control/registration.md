# form-field-control registration

### packages/nsh/harness/Harness.tsx

```ts
import { FormFieldControlFixture } from "./fixtures/form-field-control";
  ["form-field-control", FormFieldControlFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { FormFieldControlFixture } from "./form-field-control";
  ["form-field-control", FormFieldControlFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/FormFieldControl.tsx": {
      "module": "src/ui/form-field-control.tsx",
      "exports": {
        "FormFieldControl": "FormFieldControl"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "edit",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_edit from "./edit.svg";
  "edit": icon_edit,
```

`edit.svg` is committed.

### packages/nsh/DOCUMENTATION.md

```md
| form-field-control | `components/chat/FormFieldControl.tsx` | `src/ui/form-field-control.tsx` | Every field type: external link (`openUrl`), boolean row, number and integer inputs (decimal or number pad; `minimum`/`maximum` as the accessibility value range; text that is not a number passes `null`), single and multiple choice rows with the recommended badge and descriptions, Other with its answer field, and the plain answer field. The field takes `dominantTextDirection` of its texts. `AutoGrowTextarea` grows from 2 to 10 lines of 20 px from the input's `onContentSizeChange` and scrolls past the cap; React's wrapper `minHeight` reservation guards a DOM measuring pass NSH does not run. React's `onTextKeyDown` is `enterSends` and `onTextEnter(shortcut)`: a focused native input reports no key events, so plain Enter arrives as the input's submit and Ctrl/Cmd+Enter as a key binding held while the field has the focus. Not ported: the `:` emoji picker of `useEmojiPicker` (a DOM textarea hook, not admitted; NSH has no emoji picker unit yet), `step`, and the browser's number spinner. |
```

## Lifted props

- `onTextKeyDown` became `enterSends` and `onTextEnter(shortcut)`, and `onNumberShortcutEnter` carries Ctrl/Cmd+Enter from a number field.

## Needs from other units

- `form-markdown`: `FormMarkdown` with `content`, `size` (`"meta" | "micro"`), `class`.
- An emoji picker unit for answer fields (React's `useEmojiPicker`), when one is ported.

## Behavior notes

- Keyboard: every choice row, the boolean row, Other and the link are pressables (choice rows and Other are buttons with a pressed state, as React's choice rows are; the boolean row is a `checkbox`, the link a `link`) and a keyboard-visible focus ring; Enter or Space activates the focused one. The headless test API cannot read focus, so the focus path is in `interactions.json` (`form-field-control-options-key`, `form-field-control-options-focus`) rather than in the behavior test.
- React's `FormFieldControl.test.tsx` cases map to the two "a long answer grows to ten lines…" tests (200 px cap with scrolling, 40 px after clearing, the answer passed through `updateValue`).
