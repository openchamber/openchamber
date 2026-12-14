## `packages/nsh/harness/Harness.tsx`

```tsx
import { MetaRowFixture } from "./fixtures/reference-meta-editors";
  ["reference-meta-editors", MetaRowFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MetaRowFixture } from "./reference-meta-editors";
  ["reference-meta-editors", MetaRowFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/references/ReferenceMetaEditors.tsx": {
      "module": "src/ui/reference-meta-editors.tsx",
      "exports": {
        "MetaRow": "MetaRow",
        "ReferenceAssigneesRow": "ReferenceAssigneesRow",
        "LoadError": "LoadError"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Reference metadata editors | `packages/ui/src/components/references/ReferenceMetaEditors.tsx` | `src/ui/reference-meta-editors.tsx`: `MetaRow`, `ReferenceAssigneesRow`, `LoadError` | NSH has no roles for a description list's term and definition. The term is readable text, and the value leaves its children's roles intact. |
```

## Lifted props

None.

## Needs from other units

`reference-picker-row` provides `RowPerson` with the React `name` and `avatarUrl` props. It owns avatar loading, initials and truncation.

## Fixture coverage

The fixture uses the Spanish catalog and includes a right-to-left frame. The React fixture tags the actual description terms, definitions, assignee rows and checkbox parts.

This module has no dedicated React tests or controls of its own. The fixtures pass a checkbox into the assignee control slot to verify that it replaces the roster and keeps its accessible name, disabled state and keyboard behavior.
