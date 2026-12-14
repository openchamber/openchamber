# use-file-preview-rendering registration

### packages/nsh/harness/Harness.tsx

```tsx
import { UseFilePreviewRenderingFixture } from "./fixtures/use-file-preview-rendering";
```

```tsx
  ["use-file-preview-rendering", UseFilePreviewRenderingFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UseFilePreviewRenderingFixture } from "./use-file-preview-rendering";
```

```ts
  ["use-file-preview-rendering", UseFilePreviewRenderingFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/files/view/useFilePreviewRendering.tsx": {
      "module": "src/ui/use-file-preview-rendering.tsx",
      "exports": {
        "useFilePreviewRendering": "useFilePreviewRendering"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| File preview rendering | `views/files/view/useFilePreviewRendering.tsx` | `src/ui/use-file-preview-rendering.tsx`: `useFilePreviewRendering(args)` with React's argument groups, returning `blockWidgets`, `showCanvas`, `markdownDocumentAssets` and `isLargeFile` as accessors, the two scroller setters, and `renderShikiFileView(file, content)`: the read-only file in `nsh/base`'s `Editor` (language from the extension, else the file name; React's wrap; line numbers; the editor code metrics' font size and line height) | Pierre's `File` (shiki in a shadow root, its worker pool, its `VirtualizerContext` and the large file cache key): NSH's `Editor` highlights and virtualizes the file itself, so `useFileViewVirtualizer`, `useWorkerPool`, `pierreTheme` and the cache key have no counterpart. The scroll position (`useFilePreviewScrollPosition`) reads the DOM and Pierre's virtual file; it comes in as `filePreviewScrollPosition`. `useMarkdownLocalAssets` is the one memo it is, computed in place since its module is not shared |
```

## Lifted props

- `filePreviewScrollPosition?: (positionKey) => { setScroller, restore }`: `useFilePreviewScrollPosition` (`components/views/useFilePreviewScrollPosition.ts`, DOM and Pierre bound). Absent, the setters only hand the scroller to `markdownPreviewRef` and `mdPreviewContainerRef`, and nothing is restored. The code view calls `restore` when the editor is laid out, where React restores on Pierre's `onPostRender`.
- `fileEditorExtensions.editorCode` is `{ lineHeight, style }` as `useEditorCodeMetrics` gives it; the font size is read from its `--text-code`.
- `fileComments.markdownPreviewRef` and `markdownPreview.mdPreviewContainerRef` hold an NSH `ScrollRef` (React's `HTMLDivElement`).

## Needs from other units

- `code-mirror-comment-widgets` (`./code-mirror-comment-widgets`, on the branch): `buildCodeMirrorCommentWidgets(options)` with React's options, returning `BlockWidgetDef[]` of `code-mirror-editor`. Met; each input widget passes the editor's `onCommentFocus` to its `InlineCommentInput`, so the focused comment stays above the phone keyboard.
- `use-file-comments` (`./use-file-comments`, on the branch): `useFileComments` whose result has React's fields (`cancel`, `commentText`, `deleteDraft`, `editingDraftId`, `filesLineDrafts`, `handleSaveComment`, `isDragging`, `lineSelection`, `markdownPreviewRef`, `setCommentText`, `setLineSelection`, `startEdit`). Met; its `markdownPreviewRef` holds a `ViewRef`, and the `ScrollRef` the markdown scroller setter stores is one.
- The files view (`files-view`) passes `blockWidgets()` to the source editor (`render-file-source-editor`'s `filePreviewRendering.blockWidgets`) and calls the other accessors where React reads the values (`isLargeFile()` for `render-file-viewer`, `showCanvas()` for the canvas and the content). Met.

## Fixture

Each state renders `renderShikiFileView` for its file and, above it, one line with what the hook returns for those arguments (`showCanvas`, `isLargeFile`, the markdown assets' colour scheme or none, and the number of comment widgets), written the same way by both fixtures (`previewResultText` in the states file), so the comparison checks the values as well as the layout. The states cover each branch of the hook's inputs: wrapped, scrolled, no extension, narrow, RTL, dark theme, a large file (over `LARGE_FILE_CHAR_THRESHOLD`, React's virtualized Pierre path), loading, an error and another loaded file (each with a mountable canvas that stays hidden), text edit mode, canvas preview and canvas edit, markdown preview in light and dark, a JSON tree, and a line selection that adds the new-comment widget. The React fixture hands `setMainPreviewScroller` the scrolling box around the view, as `renderFileViewer` does; the NSH editor scrolls itself, so the NSH fixture reads the scroll keys through `filePreviewScrollPosition` probes instead.
