## `packages/nsh/harness/Harness.tsx`

```tsx
import { WalkthroughHunkRunFixture } from "./fixtures/walkthrough-hunk-run";
  ["walkthrough-hunk-run", WalkthroughHunkRunFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { WalkthroughHunkRunFixture } from "./walkthrough-hunk-run";
  ["walkthrough-hunk-run", WalkthroughHunkRunFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/walkthrough/WalkthroughHunkRun.tsx": {
      "module": "src/ui/walkthrough-hunk-run.tsx",
      "exports": {
        "WalkthroughHunkRun": "WalkthroughHunkRun"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Walkthrough hunk run | `views/walkthrough/WalkthroughHunkRun.tsx` | `src/ui/walkthrough-hunk-run.tsx` passes merged hunk metadata to the inline diff viewer and routes find by run key | The caller supplies `fileDiff` because the patch parser is outside the NSH shared-module list. Diff row controls and gestures belong to `pierre-diff-viewer`. |
```

## Lifted props

- `fileDiff?: PierreDiffViewerProps["fileDiff"]` is the result of `fileDiffFromPatch(path, mergeRunPatch(hunks))` from `@/lib/diff/patchFileDiff` for a nonempty merged patch. The caller supplies metadata for the current path and hunks. While metadata is absent, the run renders nothing, as React does for an empty merged patch.
- `file-diffs.ts` records the real parser output for the shared fixture inputs. The React fixture parses those inputs through the original component.

## Needs from other units

- `pierre-diff-viewer` supplies `PierreDiffViewer`, `DiffFindWordRequest`, and `PierreDiffViewerHandle`. The run passes the React viewer props, including `layout="inline"`, prepared `fileDiff`, and `commentOrigin`. It expects a callback `ref` with the find handle on attach and `null` on detach, and a word request from Ctrl-click or Cmd-click with `word`, `lineNumber`, `side`, and `spanStart`.
- The run has no controls, keyboard bindings, or hover targets of its own. Line selection, comment controls, and modifier-click belong to the viewer. The interaction-step format does not express a modified click. The behavior test covers the run's find-handle registration and its cleanup when the key changes.
- The run's layout checks compare each fixture frame. Pierre's code is in a shadow root that the unit dump does not traverse. The native behavior test checks the code lines in each frame; row-level color and geometry comparisons belong to the viewer.
