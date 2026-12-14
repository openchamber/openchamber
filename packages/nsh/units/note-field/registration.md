# Note field registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ShortTextareaFixture } from "./fixtures/note-field";
  ["note-field", ShortTextareaFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ShortTextareaFixture } from "./note-field";
  ["note-field", ShortTextareaFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/uiBlocks/NoteField.tsx": {
      "module": "src/ui/note-field.tsx",
      "exports": {
        "ShortTextarea": "ShortTextarea",
        "NoteField": "NoteField",
        "NoteToggle": "NoteToggle",
        "NoteOnlyButton": "NoteOnlyButton"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Note field | `components/chat/uiBlocks/NoteField.tsx` | `src/ui/note-field.tsx` | The NSH `Textarea` does not forward autofocus, composition events, or a native length limit. `ShortTextarea` rejects over-limit insertions at its change callback. Browser-only textarea attributes and events have no native counterpart here. |
```

## Lifted props

None.

## Needs from other units

`textarea`: forward `autoFocus`, native `maxLength`, and `onCompositionChange` to the input. The note uses a focused shortcut binding, which cannot inspect React's DOM IME event. The input needs to enforce its length limit natively to truncate a paste without replacing unrelated text or moving the caret.
