## packages/nsh/harness/Harness.tsx

```tsx
import { DiffDataFixture } from "./fixtures/diff-data";
  ["diff-data", DiffDataFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DiffDataFixture } from "./diff-data";
  ["diff-data", DiffDataFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/diffView/diffData.tsx": {
      "module": "src/ui/diff-data.tsx",
      "exports": {},
      "values": {
        "EMPTY_COMPARISON_DIFF": "EMPTY_COMPARISON_DIFF",
        "LARGE_PATCH_CHARS": "LARGE_PATCH_CHARS",
        "comparisonResultDiffData": "comparisonResultDiffData",
        "countPatchChangedLines": "countPatchChangedLines",
        "createComparisonDiffFromPatch": "createComparisonDiffFromPatch",
        "createComparisonDiffFromVersions": "createComparisonDiffFromVersions",
        "createTextDiffDataFromPatch": "createTextDiffDataFromPatch",
        "diffDataToFileDiff": "diffDataToFileDiff",
        "findPayloadRevision": "findPayloadRevision",
        "formatDiffTotals": "formatDiffTotals",
        "getFirstChangedModifiedLine": "getFirstChangedModifiedLine",
        "isFindRevealFor": "isFindRevealFor",
        "isNewStatusFile": "isNewStatusFile",
        "isStagedStatusFile": "isStagedStatusFile",
        "isWorkingStatusFile": "isWorkingStatusFile",
        "keepSameDiff": "keepSameDiff",
        "patchShowsLine": "patchShowsLine",
        "toAbsolutePath": "toAbsolutePath",
        "toNestedFileEntries": "toNestedFileEntries",
        "toWorkingFileEntry": "toWorkingFileEntry"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Diff data | `packages/ui/src/components/views/diffView/diffData.tsx` | `src/ui/diff-data.tsx`: diff data helpers and `formatDiffTotals` on `DiffCount` | The data helpers are packages/ui's own, re-exported; only the totals are drawn here. |
```

## Shared code

Every helper but `formatDiffTotals` is packages/ui's own, re-exported from `@/components/views/diffView/diffData`, so a patch or a pair of file versions is read by the same parser as in React. That module and `@/lib/diff/patchFileDiff` behind it wait for the admission sweep.

`formatDiffTotals` renders static counts. Loading and errors are comparison data states exercised in the helper tests. The totals have no controls or interaction steps.

## Needs from other units

None. The totals helper uses the landed `DiffCount` unit.
