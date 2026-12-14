# magic-prompts-page registration

## packages/nsh/harness/Harness.tsx

```
import { MagicPromptsPageFixture } from "./fixtures/magic-prompts-page";
  ["magic-prompts-page", MagicPromptsPageFixture],
  ["magic-prompts-page-no-project", MagicPromptsPageFixture],
  ["magic-prompts-page-loading", MagicPromptsPageFixture],
  ["magic-prompts-page-load-error", MagicPromptsPageFixture],
  ["magic-prompts-page-global-overrides", MagicPromptsPageFixture],
  ["magic-prompts-page-project-overrides", MagicPromptsPageFixture],
  ["magic-prompts-page-project-invalid", MagicPromptsPageFixture],
  ["magic-prompts-page-saving", MagicPromptsPageFixture],
  ["magic-prompts-page-resetting", MagicPromptsPageFixture],
  ["magic-prompts-page-write-error", MagicPromptsPageFixture],
  ["magic-prompts-page-stale-read", MagicPromptsPageFixture],
  ["magic-prompts-page-walkthrough", MagicPromptsPageFixture],
  ["magic-prompts-page-fusion", MagicPromptsPageFixture],
  ["magic-prompts-page-narrow", MagicPromptsPageFixture],
  ["magic-prompts-page-rtl", MagicPromptsPageFixture],
  ["magic-prompts-page-uk", MagicPromptsPageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { MagicPromptsPageFixture } from "./magic-prompts-page";
  ["magic-prompts-page", MagicPromptsPageFixture],
  ["magic-prompts-page-no-project", MagicPromptsPageFixture],
  ["magic-prompts-page-loading", MagicPromptsPageFixture],
  ["magic-prompts-page-load-error", MagicPromptsPageFixture],
  ["magic-prompts-page-global-overrides", MagicPromptsPageFixture],
  ["magic-prompts-page-project-overrides", MagicPromptsPageFixture],
  ["magic-prompts-page-project-invalid", MagicPromptsPageFixture],
  ["magic-prompts-page-saving", MagicPromptsPageFixture],
  ["magic-prompts-page-resetting", MagicPromptsPageFixture],
  ["magic-prompts-page-write-error", MagicPromptsPageFixture],
  ["magic-prompts-page-stale-read", MagicPromptsPageFixture],
  ["magic-prompts-page-walkthrough", MagicPromptsPageFixture],
  ["magic-prompts-page-fusion", MagicPromptsPageFixture],
  ["magic-prompts-page-narrow", MagicPromptsPageFixture],
  ["magic-prompts-page-rtl", MagicPromptsPageFixture],
  ["magic-prompts-page-uk", MagicPromptsPageFixture],
```

## packages/nsh/ui-units.json

```
    "components/chat/ErrorResponseDetails.tsx": {
      "module": "src/ui/error-response-details.tsx",
      "exports": {
        "ErrorResponseDetails": "ErrorResponseDetails"
      }
    },
    "components/chat/LongErrorText.tsx": {
      "module": "src/ui/long-error-text.tsx",
      "exports": {
        "LongErrorText": "LongErrorText"
      }
    },
    "components/chat/message/parts/PlainDiffFallback.tsx": {
      "module": "src/ui/plain-diff-fallback.tsx",
      "exports": {
        "PlainDiffFallback": "PlainDiffFallback"
      }
    },
    "components/chat/message/parts/toolRow/ToolScrollableSection.tsx": {
      "module": "src/ui/tool-scrollable-section.tsx",
      "exports": {
        "ToolScrollableSection": "ToolScrollableSection"
      }
    },
    "components/sections/magic-prompts/MagicPromptsPage.tsx": {
      "module": "src/ui/magic-prompts-page.tsx",
      "exports": {
        "MagicPromptsPage": "MagicPromptsPage"
      }
    },
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Magic Prompts settings | `sections/magic-prompts/MagicPromptsPage.tsx` | `src/ui/magic-prompts-page.tsx`: global and project editing, the built-in and inherited baselines, read failures and retry, per-scope writes and reset, drafts preserved through background updates | The host supplies the library Settings target, selected prompt group, project theme, and typed Magic Prompts API. The native page never substitutes built-in values after a failed read. |
```

## Lifted props

- `api` supplies the same Magic Prompts definitions, resolver, reads, and mutations as `lib/magicPrompts`. The page uses the selected runtime key and target for each read or mutation. Without the API it does not enable editing.
- `selectedPromptId` supplies `useMagicPromptsStore`'s group ID. It defaults to Commit Message.
- `directory` is the library Settings target's route directory (null for VS Code); `project` is the resolved Settings project, including the matching remote node project when applicable. They replace the Settings target hooks and node/project stores. The project is never inferred from the active chat.
- `projectTheme` supplies `useThemeSystem().currentTheme` for the ported project label. Without it the page can label the project as text.

## Needs from other units

- `settings-page-layout`, `settings-section`, and `settings-info-hint` supply the same layout, section, stacked field, chip group and info components. The fixture addresses the group items with `${testID}-${value}`.
- `draft-target-selectors` re-exports `ProjectLabel` with `project` and `theme`.

## React test mapping

Every test in `MagicPromptsPage.test.tsx` has a corresponding native behavior assertion. The fixture keeps the Settings project separate from the chat project, checks project/global mutation payloads, and holds a read or a write to check that stale reads cannot replace newer writes, one context can have only one write, and later typing survives a save. The invalid-project fixture repairs the stored scope on Retry. Loading, read failure, write failure, blank prompts, and scope availability have separate assertions.
