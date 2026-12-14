## `packages/nsh/harness/Harness.tsx`

```tsx
import { FileContentMatchSummaryFixture } from "./fixtures/file-content-match-summary";
  ["file-content-match-summary", FileContentMatchSummaryFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FileContentMatchSummaryFixture } from "./fixtures/file-content-match-summary";
  ["file-content-match-summary", FileContentMatchSummaryFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/files/FileContentMatchSummary.tsx": {
      "module": "src/ui/file-content-match-summary.tsx",
      "exports": {
        "FileContentMatchSummary": "FileContentMatchSummary"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| File content match summary | `views/files/FileContentMatchSummary.tsx` | `src/ui/file-content-match-summary.tsx` | None. The containing search result owns activation, focus and selection. |
```

## Lifted props

None. The summary uses the admitted `lib/search/matchSegments.ts` helper and the shared `FileContentSearchMatch` type.

## Needs from other units

`file-type-icon` supplies `FileTypeIcon` with React's `filePath` and `className` props. The icon is decorative.
