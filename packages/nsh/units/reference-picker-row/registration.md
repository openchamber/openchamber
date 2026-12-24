# reference-picker-row registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ReferencePickerRowFixture } from "./fixtures/reference-picker-row";
```

```tsx
  ["reference-picker-row", ReferencePickerRowFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReferencePickerRowFixture } from "./reference-picker-row";
```

```ts
  ["reference-picker-row", ReferencePickerRowFixture],
```

### packages/nsh/ui-units.json

```json
    "components/references/ReferencePickerRow.tsx": {
      "module": "src/ui/reference-picker-row.tsx",
      "exports": {
        "RowPerson": "RowPerson",
        "ReferenceLabelChips": "ReferenceLabelChips",
        "DiscussionCategory": "DiscussionCategory",
        "ChecksGlyph": "ChecksGlyph",
        "ReferencePickerRow": "ReferencePickerRow"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "chat-1",
  "chat-check",
  "chat-off",
  "checkbox-blank-circle",
  "corner-down-right",
  "discuss",
  "file-code",
  "git-close-pull-request",
  "git-pr-draft",
  "record-circle",
  "time",
```

### packages/nsh/src/ui/icons/index.ts

The import and map lines `node tools/icons.mjs` writes for the eleven names above (`import icon_chat_1 from "./chat-1.svg";` … `"time": icon_time,`). The SVG files are committed.

### packages/nsh/DOCUMENTATION.md

```md
| Reference picker row | `references/ReferencePickerRow.tsx` | `src/ui/reference-picker-row.tsx`: `ReferencePickerRow` (option role, selected while highlighted, a press highlights and a double click also activates, the checkbox toggles without reaching the row, state glyph in the `pr-*` / muted token React's `var(--…)` names, title clamped to two lines, the meta line: number, author or assignee with avatar or initial, relative time, comments, upvotes and category, the diff mark, sub-issue progress, priority, repository badge, two label chips and a count), `RowPerson`, `ReferenceLabelChips`, `DiscussionCategory`, `ChecksGlyph` | `scrollIntoView` of the highlighted row (the list owner scrolls its list in NSH); `React.memo` (NSH reruns only what reads changed props); title and parent `dir="auto"` (they take the layout direction) |
```

## Lifted props

- `sourceControlProvider?: SourceControlProviderDescriptor` ← `lib/source-control/providers/registry.ts` `useSourceControlProvider(reference.provider)`; absent, `unknownProviderDescriptor(provider)`, the registry's own fallback (`#` prefixes).
- `trackerDescriptor?: TrackerDescriptor` ← `lib/trackers/registry.ts` `useTrackerDescriptor(provider)`; absent, `unknownTrackerDescriptor(provider)`, the registry's fallback (no labels, children or priority).

`hooks/useAvatarImage.ts` is not lifted: its `broken` flag is the row's own state of the image's `onError`, kept per URL as the hook does.

## Type note

`repositoryStateLook` and `trackerStateGlyph` return React's `IconName`, a wider union than NSH's registered names, so assigning `look.icon` to NSH's `IconName` is the one error writer-check reports as an icon registration. Every name those two helpers return is registered (`record-circle`, `checkbox-circle`, `close-circle`, `file-copy`, `git-merge`, `git-close-pull-request`, `git-pr-draft`, `git-pull-request`, `chat-check`, `discuss`, `chat-off`, `checkbox-blank-circle`); the error goes away once NSH's icon set covers React's.

## Label chips

React's chips are CSS flex items, which shrink by default, so a long list wraps inside its row and a long name is cut at 9rem with an ellipsis. NSH items keep their full width unless told otherwise. `ReferenceLabelChips` therefore puts `shrink` on the group, or the chips run past the window edge on one line, and `min-w-0 shrink` on the name, or a long name draws over the next chips.
