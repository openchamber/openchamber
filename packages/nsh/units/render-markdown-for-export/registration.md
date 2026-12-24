## `packages/nsh/harness/Harness.tsx`

```tsx
import { RenderMarkdownForExportFixture } from "./fixtures/render-markdown-for-export";
  ["render-markdown-for-export", RenderMarkdownForExportFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { RenderMarkdownForExportFixture } from "./render-markdown-for-export";
  ["render-markdown-for-export", RenderMarkdownForExportFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/markdown/renderMarkdownForExport.tsx": {
      "module": "src/ui/render-markdown-for-export.tsx",
      "exports": {},
      "values": {
        "renderMarkdownForExport": "renderMarkdownForExport"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Markdown export | `packages/ui/src/components/chat/markdown/renderMarkdownForExport.tsx` | `src/ui/render-markdown-for-export.tsx`: detached native Markdown document and plain text | The hidden React mount, HTML clone and DOM-specific assertions have no native counterpart. The fixtures display the plain-text output of each exporter; native rich clipboard serialization and image capture belong to the export consumer. |
```

## Lifted props

- `preparedHighlights` replaces `streamdownCode.ts`'s `prepareExportHighlight` result with native inline runs, keyed by language and code. Without a prepared result, the document contains unstyled source.
- `mermaidDiagrams` replaces `mermaidRenderers.ts`'s diagram output with native blocks keyed by Mermaid source. Without a rendered diagram, the source stays a code block. Copy always returns the source.
- `uiBlocks` replaces `uiBlocks/useUiBlockComponent.ts`'s loaded renderer output with native blocks keyed by program source. It applies only to reply images. Without a rendered block, the reply keeps the fenced source. Prompt images and copies retain their original code.

## Export contract

`renderMarkdownForExport` preserves the input options and returns a promise for a detached `TextViewDocument`, its plain text, the capture width, and optional theme and syntax-style metadata. `markdownRendererLoader.ts`'s React renderer and `selectionMarkdown.ts`'s detached HTML normalization have no native runtime mapping. NSH parses into a native document and removes request-bearing media by emitting only their labels. It preserves link text for unsafe or unsupported schemes; browser and editor-specific protocol handling stays with those runtimes. Consecutive paragraphs that hold only an image become one paragraph with one line per label, because React's Streamdown draws such a paragraph without its `<p>` and the plain-text serializer then keeps the single line breaks between them. A hard line break in the plain text is a blank line, as React's serializer counts both the `<br>` and the newline after it; the document keeps one break. The helper owns no controls, focus, loading UI or error UI. Failures reject the promise.

The React fixture calls the real export helper, including its `I18nProvider`, then uses the shared plain-text serializer. The NSH fixture shows the native result's plain text. The layout check covers this projection; the behavior test also inspects formatting and media safety in the native document. In a headless test the approximate glyph widths wrap two lines of the narrow state that fit live, so its height there is 180 px instead of 140 px. Compare that state in a loop pair. The test does not compare the original SVG geometry, highlighted HTML spans, disabled controls inside a rendered UI block or disposal of browser nodes.

## Interactions

The helper draws no controls, so it has no `interactions.json`.
