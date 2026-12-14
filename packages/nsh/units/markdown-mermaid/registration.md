## packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownMermaidFixture } from "./fixtures/markdown-mermaid";
  ["markdown-mermaid", MarkdownMermaidFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MarkdownMermaidFixture } from "./markdown-mermaid";
  ["markdown-mermaid", MarkdownMermaidFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/markdown/MarkdownMermaid.tsx": {
      "module": "src/ui/markdown-mermaid.tsx",
      "exports": {
        "MarkdownMermaid": "MarkdownMermaid"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "download",
  "focus-3",
  "zoom-in",
  "zoom-out"
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_download from "./download.svg";
import icon_focus_3 from "./focus-3.svg";
import icon_zoom_in from "./zoom-in.svg";
import icon_zoom_out from "./zoom-out.svg";
  "download": icon_download,
  "focus-3": icon_focus_3,
  "zoom-in": icon_zoom_in,
  "zoom-out": icon_zoom_out,
```

## packages/nsh/DOCUMENTATION.md

```md
| Markdown Mermaid | `packages/ui/src/components/chat/markdown/MarkdownMermaid.tsx` | `src/ui/markdown-mermaid.tsx`: SVG image, ASCII and source fallback, toolbar, zoom and pan, clipboard and preview payload | A host supplies Mermaid renderers and SVG saving. Browser HTML export and the fullscreen host are outside this unit. Native images flatten the SVG palette and omit font network requests. NSH supplies focus-within for toolbar visibility and its wheel listener cannot pass ordinary scroll through to the transcript. |
```

## Lifted props

| Props | React source | Native contract |
|---|---|---|
| `theme`, `purpose`, `mermaidControls`, `onShowPopup` | `MarkdownPresentationContext.tsx` | The host supplies the presentation values. The default palette comes from the current native theme. Controls are opt-in. `mermaidControls.toolbarSlot` accepts a render callback while the toolbar is mounted and `null` when it clears. |
| `renderers`, `loadRenderers` | `mermaidRenderers.ts` | The host supplies the two `beautiful-mermaid` render methods or a lazy loader. A loader should share its in-flight import and cache its loaded module. Incomplete diagrams skip rendering and load. A missing renderer, pending load or render failure shows the source. |
| `diagramNumber` | `MarkdownMermaid.tsx`, DOM lookup using `mermaidViewer.ts`'s `MERMAID_BLOCK_SELECTOR` | The host supplies the 1-based position in its Markdown content. Outside a numbered Markdown host, the preview title uses 0 as in React. |
| `onDownloadSvg` | `MarkdownMermaid.tsx`, browser Blob URL and anchor click | The host saves the original SVG with the theme colors resolved and the filename `diagram.svg`. |

`lib/clipboard.ts` uses the browser clipboard and a DOM fallback. NSH uses `Clipboard.writeText` and shows copied feedback only when the platform accepts the write.

## Needs from other units

`action-toolbar/action-toolbar.tsx` supplies the existing tooltip button. It exposes no ID on the tooltip content, so verification steps use the trigger ID and the behavior test reads the tooltip label. `MarkdownMermaid` delegates preview hosting and dismissal to the caller, including Escape, mobile Back and the open flag.

## Verification states

The rendering preference is global in React and NSH. The `markdown-mermaid-mode` fixture button switches to ASCII, and the ASCII interaction completes and copies the sequence diagram. The initial renderer-loading frame is transient in React. The native fixture also accepts `loading=true` for a deterministic check of the source-to-SVG transition.

The native fixture's diagram strings come from the installed `beautiful-mermaid` renderer with the same options as React. The React fixture renders the component with its real store and presentation provider.
