# Scheduled task editor fields

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ScheduledTaskEditorFieldsFixture } from "./fixtures/scheduled-task-editor-fields";
  ["scheduled-task-editor-fields", ScheduledTaskEditorFieldsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ScheduledTaskEditorFieldsFixture } from "./scheduled-task-editor-fields";
  ["scheduled-task-editor-fields", ScheduledTaskEditorFieldsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/ScheduledTaskEditorFields.tsx": {
      "module": "src/ui/scheduled-task-editor-fields.tsx",
      "exports": {
        "FieldLabel": "FieldLabel",
        "ScheduledTaskCheckField": "ScheduledTaskCheckField"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Scheduled task editor fields | `session/ScheduledTaskEditorFields.tsx` | `src/ui/scheduled-task-editor-fields.tsx`: `FieldLabel` and `ScheduledTaskCheckField` on the native textarea | `htmlFor` cannot focus the textarea; the input has an explicit accessible name. The shared textarea does not expose native input limits, a separator role, or the React emoji picker. The editor caps the value sent to its owner. |
```

## Lifted props

None. The check field reads translations from NSH's i18n catalog and takes the same controlled value and change callback as React.

## Needs from other units

`textarea` needs an input ref so pressing an associated label can focus the field without adding a tab stop. It also needs a native UTF-16 limit to match React. NSH's input limit counts code points, and the shared textarea reports only the edited value, without the range affected. The owner receives at most 4,000 UTF-16 units for a fresh check. An overflowing edit of existing text is discarded rather than guessing which part of the command to keep. The native input can display excess text until the controlled value changes.

`textarea` owns vertical scrolling and drag-to-resize. Its resize affordance is named and has NSH's `adjustable` role; there is no `separator` role. The initial field height is 52 pt, but both implementations use an 82 pt resize floor before the wrapper and footer are added. The shared unit does not open React's inline emoji picker or forward a separate spellchecking flag. The native input already disables autocorrection and autocapitalization. The interaction file covers hover, typing and Tab then Enter; the headless test also drives the resize drag, which the interaction file format does not support.

The React source has no component tests. It renders no disabled, loading, or error state.
