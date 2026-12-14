# nested-repository-changes registration

## packages/nsh/harness/Harness.tsx

```tsx
import { NestedRepositoryChangesFixture } from "./fixtures/nested-repository-changes";
  ["nested-repository-changes", NestedRepositoryChangesFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { NestedRepositoryChangesFixture } from "./nested-repository-changes";
  ["nested-repository-changes", NestedRepositoryChangesFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/diffView/NestedRepositoryChanges.tsx": {
      "module": "src/ui/nested-repository-changes.tsx",
      "exports": { "NestedRepositoryChanges": "NestedRepositoryChanges" }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| NestedRepositoryChanges | `components/views/diffView/NestedRepositoryChanges.tsx` | `src/ui/nested-repository-changes.tsx`: fresh nested status, retry, expandable changed files, deferred large diffs, search reveal and opening a project | The host supplies its runtime-scoped Git APIs and project/draft actions. Stale requests are ignored. File previews, totals and find registration use the corresponding NSH dependencies. |
```

## Lifted props

- `git`: the same `getGitStatus`, `getGitDiff`, and `getGitFileDiff` methods from `useRuntimeAPIs().git`.
- `runtimeKey`: the host runtime's current key, read when the request starts and when its result arrives.
- `unavailableReason`: identifies the host `GitPathUnavailableError` and returns its reason. Other errors use the delivered message.
- `addProject`, `openNewSessionDraft`: the actions React reads from the projects and session stores.
- `initialExpandedPaths`: the fixture's initial disclosure state. The React fixture presses the same row to reach it, including large diffs that have not been rendered yet.

## Needs from other units

- `diff-data`: `toNestedFileEntries`, staged/working checks, patch conversion and `formatDiffTotals`.
- `file-type-icon`: `FileTypeIcon` with `filePath` and `class`.
- `inline-diff-viewer` and `pierre-diff-viewer`: the viewer and search handles with their existing props.

No adjacent React tests. The mock Git API drives the same requests on both sides and covers status, list and diff errors, missing path reasons, staged renames, working patches, and large-diff disclosure.
