# Draft project name registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DraftProjectNameFixture } from "./fixtures/draft-project-name";
  ["draft-project-name", DraftProjectNameFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DraftProjectNameFixture } from "./draft-project-name";
  ["draft-project-name", DraftProjectNameFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/DraftProjectName.tsx": {
      "module": "src/ui/draft-project-name.tsx",
      "exports": {
        "DraftProjectName": "DraftProjectName"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Draft project name | `chat/DraftProjectName.tsx` | `src/ui/draft-project-name.tsx`: inline name and punctuation as plain text, and a width morph | Native text lays out the punctuation as a styled run; it uses the React fallback for the last grapheme because NSH has no `Intl.Segmenter`. Native layout animation replaces the DOM width observer. |
```

## Lifted props

None.

## Needs from other units

None.

## Paired states and behavior

The project name is plain text, as React's since `dda74bc58c`: no state is a button, and a press or a key reaches nothing. The project picker stays in the draft target row and its `open_draft_project_picker` shortcut.
