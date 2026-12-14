# render-file-viewer registration

`renderFileViewer` is a render helper (codemod: cannot), written by hand: the same function name and argument object, returning NSH elements.

## packages/nsh/harness/Harness.tsx

```
import { RenderFileViewerFixture } from "./fixtures/render-file-viewer";
  ["render-file-viewer", RenderFileViewerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { RenderFileViewerFixture } from "./render-file-viewer";
  ["render-file-viewer", RenderFileViewerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/view/renderFileViewer.tsx": {
      "module": "src/ui/render-file-viewer.tsx",
      "exports": {
        "renderFileViewer": "renderFileViewer"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| File viewer (render helper) | `views/files/view/renderFileViewer.tsx` | `src/ui/render-file-viewer.tsx`: the discard dialog, the toolbar row only with a file (36 pt, top edge line), the whole-file comment panel, the extension notice, and the content filling the rest | The content is not wrapped in `ScrollableOverlay`: every NSH file content scrolls itself (the source editor and the code view are `nsh/base` editors, the markdown preview takes `setMainMarkdownScroller`), and a scroll view around them would leave them unbounded. So `previewScroller` is not attached and `isLargeFile` (CSS `overflow-anchor`) has no effect; both stay in the arguments. `testID` is added: the root, `-toolbar` and `-content` |
```

## Lifted props

None. `testID?: string` is added for the fixtures and the files view.

## Needs from other units

- `use-file-preview-rendering` (on the branch): the `setMainPreviewScroller` type for `previewScroller`.
- The files view passes `isLargeFile()` and the rendered toolbar, comment panel, notice, discard dialog and content (`render-file-content`, which renders the source editor with `blockWidgets()`).

## Fixture

Each state hands the viewer placeholder parts with the same text in both fixtures (`renderFileViewerText`): a file, no file (no toolbar row), the comment panel and the notice, a large file, narrow, and RTL. The React fixture tags React's root, toolbar row and content box with the NSH unit's test ids.
