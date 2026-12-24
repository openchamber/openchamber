# Composer draft title registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ComposerDraftTitleFixture } from "./fixtures/composer-draft-title";
  ["composer-draft-title", ComposerDraftTitleFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ComposerDraftTitleFixture } from "./composer-draft-title";
  ["composer-draft-title", ComposerDraftTitleFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/composer/input/ComposerDraftTitle.tsx": {
      "module": "src/ui/composer-draft-title.tsx",
      "exports": {
        "renderDraftTitle": "renderDraftTitle"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Composer draft title | `packages/ui/src/components/chat/composer/input/ComposerDraftTitle.tsx` | `src/ui/composer-draft-title.tsx`: replaces the first project placeholder and draws the project name as plain text in one inline view, so it never breaks and is cut at the column's edge; `draftTitleLabel` gives the heading its accessible name | Browser inline line balancing does not carry over: native text wraps greedily. |
```

## Lifted props

- `options.testID` tags the prefix, project and suffix. `template` and `projectLabel` enter through the React helper's arguments; the caller chooses the translated template.

## Needs from other units

- `draft-project-name` provides `DraftProjectName` with `label` and an optional `testID` on the project name. The project name is plain text, as React's since `dda74bc58c`; the project picker stays in the draft target row and its `open_draft_project_picker` shortcut.
