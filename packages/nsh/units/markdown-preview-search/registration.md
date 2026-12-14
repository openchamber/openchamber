# markdown-preview-search registration

### packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownPreviewSearchFixture } from "./fixtures/markdown-preview-search";
  ["markdown-preview-search", MarkdownPreviewSearchFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { MarkdownPreviewSearchFixture } from "./markdown-preview-search";
  ["markdown-preview-search", MarkdownPreviewSearchFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/MarkdownPreviewSearch.tsx": {
      "module": "src/ui/markdown-preview-search.tsx",
      "exports": {
        "MarkdownPreviewSearch": "MarkdownPreviewSearch"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-down",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `src/ui/icons/arrow-down.svg` is committed.

```ts
import icon_arrow_down from "./arrow-down.svg";
  "arrow-down": icon_arrow_down,
```

### packages/nsh/DOCUMENTATION.md

```md
| Markdown preview search | `views/MarkdownPreviewSearch.tsx` | `src/ui/markdown-preview-search.tsx`: the find bar while `open`, 120 ms debounced search, `n/total` and No matches with the polite count label, previous/next wrapping (disabled without matches), Return next, Shift+Return previous, Escape and the close button close, the index kept within range when the content changes | `containerRef` and `markdownPreviewFind.ts` (DOM ranges, CSS highlights, scrolling a range into view) and `holdMarkdownBlocks` are the host's: lifted props `findMatches`, `onMatchChange`, `contentVersion`, `holdBlocks`; the focus does not go back to what had it before opening, and `focusNonce` does not refocus or select the input (the landed `Input` has no focus handle); `md:w-56` is `w-56` (NSH has no viewport breakpoints; the app is desktop-wide) |
```

## Lifted props

- `findMatches?: (query: string) => number` stands for `findPreviewRanges(container, query)` of `components/views/markdownPreviewFind.ts`: the number of trimmed, case-insensitive, non-overlapping matches in the preview. Absent: 0, as React with no container.
- `onMatchChange?: (match: { query, total, index } | null) => void` stands for the CSS highlight registration and `scrollPreviewRangeIntoView` of the same module: the host highlights every match, the current one stronger, and scrolls it into view; `null` when the search closes or goes.
- `contentVersion?: number` stands for the `MutationObserver` on the container: a new value while open with a query searches again after the debounce, keeping the index.
- `holdBlocks?: () => () => void` stands for `holdMarkdownBlocks(container)` of `components/chat/markdown/markdownWindow.ts`: held while open, released on close.

## Needs from other units

- `action-toolbar`: export `ButtonTooltip` (React's `components/ui/action-toolbar.tsx` exports it); the find bar's buttons use `Tooltip` from `./tooltip` with `side="bottom"` and `sideOffset={6}`, as `ButtonTooltip` does.
- `input`: a focus handle (`ref` with `focus()` and `select()`), for `focusNonce` and for opening while already mounted.
