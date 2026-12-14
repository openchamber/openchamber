## `packages/nsh/harness/Harness.tsx`

```tsx
import { MarkdownSvgFixture } from "./fixtures/markdown-svg";

  ["markdown-svg", MarkdownSvgFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MarkdownSvgFixture } from "./markdown-svg";

  ["markdown-svg", MarkdownSvgFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/markdown/MarkdownSvg.tsx": {
      "module": "src/ui/markdown-svg.tsx",
      "exports": {
        "MarkdownSvg": "MarkdownSvg"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Markdown SVG | `packages/ui/src/components/chat/markdown/MarkdownSvg.tsx` | `src/ui/markdown-svg.tsx`: native data image, original source on the block ref, and a decode error callback | The browser's broken-image glyph is platform chrome; the standalone native block shows the `svg` label. DOM copy attributes are represented by the block ref; the renderer that owns selection still assembles the fence. The native SVG decoder and Chromium can size or draw SVG features differently. |
```

## Lifted props

- `onSvgFailure` takes the optional callback from `MarkdownSvgFailureContext` in `packages/ui/src/components/chat/markdown/MarkdownPresentationContext.tsx`. When omitted, a failed image shows its `svg` alt label. The fixture replaces a failed image with a marker when this callback runs; the Markdown caller owns the code fallback.

## Selection copy

`blockRef` identifies the native wrapper and gives the selection owner its current, unchanged `code` through `getSource()`. This replaces the browser's `data-streamdown="svg-block"` and `data-oc-svg-source` attributes. The tests check the source on the block ref and match the native data image by the digest of the original bytes.
