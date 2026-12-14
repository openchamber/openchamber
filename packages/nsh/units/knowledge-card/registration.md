# knowledge-card registration

### packages/nsh/harness/Harness.tsx

```tsx
import { KnowledgeCardFixture } from "./fixtures/knowledge-card";
```

```tsx
  ["knowledge-card", KnowledgeCardFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { KnowledgeCardFixture } from "./knowledge-card";
```

```ts
  ["knowledge-card", KnowledgeCardFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/project-context/KnowledgeCard.tsx": {
      "module": "src/ui/knowledge-card.tsx",
      "exports": {
        "KnowledgeCard": "KnowledgeCard"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Knowledge card | `session/project-context/KnowledgeCard.tsx` | `src/ui/knowledge-card.tsx`: the card as a button named by its label (selected while it is the open entry), the `oc-tile` fill with its hover tone or the selection tint, the header with its actions (a press there does not open the card), the body and footer, and the row's context menu when it has menu items | `data-knowledge-entry-id` (a DOM hook for scrolling to an entry) and `aria-current` have no NSH counterpart; the selection is `accessibilityState.selected`. The focus-visible hover fill is NSH's focus. Base UI's `render` prop (the card as the menu's trigger element) is the card passed as the menu's child |
```

## Lifted props

None.

## Needs from other units

- `knowledge-actions` (`./knowledge-actions`): `KnowledgeRowContextMenu` with `items` and the trigger as `children` (React's `render` element plus its children are one NSH element here), and the `KnowledgeMenuItem` type.
