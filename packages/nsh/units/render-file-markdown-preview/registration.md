# render-file-markdown-preview registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RenderFileMarkdownPreviewFixture } from "./fixtures/render-file-markdown-preview";
```

```tsx
  ["render-file-markdown-preview", RenderFileMarkdownPreviewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RenderFileMarkdownPreviewFixture } from "./render-file-markdown-preview";
```

```ts
  ["render-file-markdown-preview", RenderFileMarkdownPreviewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/view/renderFileMarkdownPreview.tsx": {
      "module": "src/ui/render-file-markdown-preview.tsx",
      "exports": {
        "renderFileMarkdownPreview": "renderFileMarkdownPreview"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| File markdown preview | `views/files/view/renderFileMarkdownPreview.tsx` (a render helper, written by hand) | `src/ui/render-file-markdown-preview.tsx`: `renderFileMarkdownPreview(args)` with React's argument shape: nothing without a selected file, the preview in NSH's `OverlayScroll` (its scroll ref goes to `setMainMarkdownScroller`), the comment menu, the large-file warning over 500 KB, the markdown with React's renderer options inside an error boundary with React's fallback, the find bar and the outline | The separate `OverlayScrollbar` element (NSH's scroll view draws its own); `onMouseDown` focusing the container is a press-down; `tabIndex`; `previewFontStyle` is an NSH view style. The arguments from `useFileDocument`, `useFileEditorExtensions`, `useFileMarkdownPreview` and `useFileTabs`, which have no units, are typed by what the helper reads |
```

## Lifted props

None: the helper takes React's arguments; `useFileComments` and `useFilePreviewRendering` are typed from their units, the other hooks' slices by the fields the helper reads.

## Needs from other units

- `file-preview-comment-menu`: `FilePreviewCommentMenu` with `containerRef`, `filePath`, `fileContent`.
- `markdown-renderer`: `SimpleMarkdownRenderer` with `content`, `documentAssets`, `class`, `frontmatter`, `enableFileReferences`, `allowRawHtml`, `svgFences`, `windowed`, `tableWidthScope`, `hostsDiagramPreview`.
- `markdown-preview-search`: `MarkdownPreviewSearch` and `MarkdownPreviewSearchProps` with `containerRef`, `open`, `onOpenChange`, `focusNonce`.
- `markdown-preview-outline`: `MarkdownPreviewOutline` and `MarkdownPreviewOutlineProps` with `containerRef`, `open`, `onOpenChange`.
- `use-file-comments`, `use-file-preview-rendering`: `useFileComments` returning `markdownPreviewRef`, `useFilePreviewRendering` returning `markdownDocumentAssets` and `setMainMarkdownScroller` (called with the preview's `ScrollRef`).
