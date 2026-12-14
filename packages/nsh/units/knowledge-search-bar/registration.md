# Knowledge search bar registration

## packages/nsh/harness/Harness.tsx

```tsx
import { KnowledgeSearchBarFixture } from "./fixtures/knowledge-search-bar";

  ["knowledge-search-bar", KnowledgeSearchBarFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { KnowledgeSearchBarFixture } from "./knowledge-search-bar";

  ["knowledge-search-bar", KnowledgeSearchBarFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/project-context/KnowledgeSearchBar.tsx": {
      "module": "src/ui/knowledge-search-bar.tsx",
      "exports": {
        "KnowledgeSearchBar": "KnowledgeSearchBar"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Knowledge search bar | `components/session/project-context/KnowledgeSearchBar.tsx` | `src/ui/knowledge-search-bar.tsx`: controlled query, focus and selection on request, Escape outside IME composition, and a close button with a hover, keyboard or touch hint | NSH has no `status` role; the no-results text remains a polite live region. No React tests for this module. |
```

## Lifted props

None. The caller already supplies `query`, `placeholder`, `nothingFound`, and `focusRequest` in React. The port uses NSH i18n for the close label and no-results message.

## Needs from other units

None. The close button stays a shared `Button`; its wrapper anchors the shared tooltip and observes focus and touch without adding a second focus stop.
