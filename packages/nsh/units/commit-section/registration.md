# commit-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CommitSectionFixture } from "./fixtures/commit-section";
  ["commit-section", CommitSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CommitSectionFixture } from "./commit-section";
  ["commit-section", CommitSectionFixture],
```

## packages/nsh/src/ui/icons/names.json

```json
  "emotion-happy",
  "git-commit",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_emotion_happy from "./emotion-happy.svg";
import icon_git_commit from "./git-commit.svg";
  "emotion-happy": icon_emotion_happy,
  "git-commit": icon_git_commit,
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/views/git/CommitSection.tsx": {
      "module": "src/ui/commit-section.tsx",
      "exports": {
        "CommitSection": "CommitSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| CommitSection | `components/views/git/CommitSection.tsx` → `src/ui/commit-section.tsx` | The `@container/commit-actions` rules (`index.css`) are the action row's measured width (`onLayout`): at most 352 pt hides the push label, at most 304 pt hides every label and narrows the buttons to `px-2`; the `--long` label class is unused here. `onCommit` and `onCommitAndPush` get no origin element (React passes the pressed button for its fly-out animation; NSH has no element to pass). Focus inside the form is `onFocusIn`/`onFocusOut` on the section. `ButtonTooltip` is the landed `Tooltip` with `sideOffset={8}` (the landed `action-toolbar` does not export it). `animate-spin` on the loader icon is kept as React's class. |
```

## Lifted props

- `isMobile?: boolean`, `hasTouchInput?: boolean`: `lib/device` `useDeviceInfo()`. Absent: desktop without touch.
- `inSpace?: boolean`: `lib/spaces/useGitPanelInSpace`. Absent: false, so commit and sync shows.

## Needs from other units

- `commit-input`: `CommitInput` with React's props (`value`, `onChange`, `onSubmit`, `placeholder`, `disabled`, `hasTouchInput`, `isMobile`).
- `ai-highlights-box`: `AIHighlightsBox` (`highlights`, `onInsert`).
- `action-toolbar`: `ButtonTooltip`.

## React fixture

The React fixture renders every state inside `TooltipProvider` and tags the parts by their aria labels and order. The reference page is a desktop browser, so React's `useDeviceInfo` gives desktop and no state is mobile.

## Interactions

`interactions.json` folds the collapsible form and opens the folded one (by press and by focus and Enter), and plays the hover tooltips of Commit and Generate and the focus of Commit & sync. The mobile layouts (the one-line header, the icon-only push) need React's `useDeviceInfo` to report a phone, which the desktop reference page does not; they stay lifted props without fixture states.
