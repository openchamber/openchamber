# draft-welcome registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DraftWelcomeFixture } from "./fixtures/draft-welcome";
```

```tsx
  ["draft-welcome", DraftWelcomeFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DraftWelcomeFixture } from "./draft-welcome";
```

```ts
  ["draft-welcome", DraftWelcomeFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/column/DraftWelcome.tsx": {
      "module": "src/ui/draft-welcome.tsx",
      "exports": {
        "DraftWelcome": "DraftWelcome"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Draft welcome | `chat/column/DraftWelcome.tsx` | `src/ui/draft-welcome.tsx`: the draft heading with the project name where its template says (isolated in a right-to-left sentence), the project name as plain text (React's since `dda74bc58c`), the fade while exiting, the preset starters submitting through the input | The heading is a wrapping row of the text before the name and `DraftProjectName` (NSH has no inline component inside a text), so `text-balance` and `wrap-anywhere` have no counterpart; `justify-center-safe` and `overflow-y-auto` are a centred column. The React fixture uses a lead draft, whose heading has no random easter-egg line. |
```

## Lifted props

- `projectLabel?: string | null` stands for `stores/useProjectsStore` (the draft's project) with `lib/utils`'s `formatDirectoryName` (not admitted). Absent, no project.
- `draftHeading?: string` stands for `components/chat/useDraftHeading`. Absent, the plain draft titles without the easter-egg lines and the lead variants.
- `requestPresetSubmit?` stands for `sync/input-store` (`useInputStore.getState().requestPresetSubmit`).

## Needs from other units

- `draft-project-name`: `DraftProjectName` (`label`, `trailingText`, `testID`) drawn at the heading's 30/36 size.
- `draft-preset-chips`: `DraftPresetChips` (`onSubmit`, `class`, `testID`).
