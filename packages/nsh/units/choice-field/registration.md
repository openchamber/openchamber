# choice-field registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ChoiceFixture } from "./fixtures/choice-field";
```

```tsx
  ["choice-field", ChoiceFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChoiceFixture } from "./choice-field";
```

```ts
  ["choice-field", ChoiceFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/uiBlocks/ChoiceField.tsx": {
      "module": "src/ui/choice-field.tsx",
      "exports": {
        "Choice": "Choice"
      }
    },
```

## packages/nsh/src/ui/icons/names.json, packages/nsh/src/ui/icons/index.ts

None.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| Choice (UI block) | `packages/ui/src/components/chat/uiBlocks/ChoiceField.tsx` | `src/ui/choice-field.tsx` | `dir` from `dominantTextDirection` is the view's `direction`. The note button's `title` and `has-[>svg]:px-1` are not ported (`px-1` holds). `cursor-not-allowed` has no NSH counterpart; a disabled option keeps `opacity-60` and its press does nothing. `useBlockProps` (keep the last props that parsed) is the unit's own parse of `blockProps.Choice`. React's `UiBlock.test.tsx` covers the whole block renderer; its Choice cases (a radio group picks one, checkboxes toggle, a disabled form takes no input, the note opens) port as this unit's behavior tests. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `form` | `React.useContext(FormContext)` (`components/chat/uiBlocks/blockForm.ts`, not admitted: a React context module) | the context's default: disabled, no values, no notes |

## Fixture

Every state is its own form (per-frame signals in NSH, a `FormContext.Provider` with state in React): a single choice with and without an answer, a multiple choice with descriptions, one with a stored note, a disabled form, a choice without a label, a long question in a narrow column, and a Hebrew one right to left.

## Needs from other units

- `note-field`: `ShortTextarea` taking `Textarea`'s NSH props plus React's `rows`, `autoFocus` and `onBlur`.
