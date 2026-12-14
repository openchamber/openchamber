# inline-diff-viewer registration

## packages/nsh/harness/Harness.tsx

```tsx
import { InlineDiffViewerFixture } from "./fixtures/inline-diff-viewer";
```

```tsx
  ["inline-diff-viewer", InlineDiffViewerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { InlineDiffViewerFixture } from "./inline-diff-viewer";
```

```ts
  ["inline-diff-viewer", InlineDiffViewerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/diffView/InlineDiffViewer.tsx": {
      "module": "src/ui/inline-diff-viewer.tsx",
      "exports": {
        "InlineDiffViewer": "InlineDiffViewer"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Inline diff viewer | `views/diffView/InlineDiffViewer.tsx` | `src/ui/inline-diff-viewer.tsx`: a submodule's summary, the binary placeholder, office documents through `OfficeDocumentDiff` with the text diff inside, image diffs side by side or stacked (original, modified or new) on `StatusImage`, everything else in `PierreDiffViewer` inline | `max-h-[70vh]` is 560 pt (70 % of the 800 pt window the fixtures use; NSH has no viewport units); `contain: layout`, `overflow-auto` on the image row (clipped instead) and `image-rendering: auto` (the default) have no counterparts; `React.memo` (NSH updates by signal) |
```

## Lifted props

None: `@/lib/toolHelpers` and `@/components/views/files/documentVersions` are admitted; `DiffData` and `DiffCommentOrigin` are type imports.

## Needs from other units

- `pierre-diff-viewer`: `PierreDiffViewer` with React's props (`ref`, `original`, `modified`, `fileDiff`, `language`, `fileName`, `commentLabel`, `commentOrigin`, `renderSideBySide`, `wrapLines`, `hideWhitespace`, `layout`, `suspended`, `hunkActions`, `onExpandContextRequest`, `pendingContextExpansion`, `contextLoading`, `onFindWordRequest`, `onUnsavedCommentChange`); the unit types its pass-through props from it.
- `office-document-diff`: `OfficeDocumentDiff` (`filePath`, `original`, `modified`, `renderText`, `testID`).
