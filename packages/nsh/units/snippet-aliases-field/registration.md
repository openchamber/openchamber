# Snippet aliases field

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SnippetAliasesFieldFixture } from "./fixtures/snippet-aliases-field";
  ["snippet-aliases-field", SnippetAliasesFieldFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SnippetAliasesFieldFixture } from "./snippet-aliases-field";
  ["snippet-aliases-field", SnippetAliasesFieldFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/snippets/SnippetAliasesField.tsx": {
      "module": "src/ui/snippet-aliases-field.tsx",
      "exports": {
        "SnippetAliasesField": "SnippetAliasesField"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Snippet aliases field | `packages/ui/src/components/sections/snippets/SnippetAliasesField.tsx` | `src/ui/snippet-aliases-field.tsx`: wrapped alias chips and a native text field; commas, whitespace, Enter and blur commit names, and Backspace removes the last alias from an empty field | The native input has no separate spell-check toggle; auto-correct, completion and capitalization are off. NSH has no HTML form submission. |
```

## Lifted props

None.

## Needs from other units

None.
