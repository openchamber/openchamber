# pdf-artifact registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PdfArtifactFixture } from "./fixtures/pdf-artifact";
```

```tsx
  ["pdf-artifact", PdfArtifactFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PdfArtifactFixture } from "./pdf-artifact";
```

```ts
  ["pdf-artifact", PdfArtifactFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/previews/PdfArtifact.tsx": {
      "module": "src/ui/pdf-artifact.tsx",
      "exports": {
        "PdfArtifact": "PdfArtifact"
      }
    },
```

## packages/nsh/src/ui/icons/names.json, packages/nsh/src/ui/icons/index.ts

None: `subtract`, `add` and `loader-4` are already registered.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| PdfArtifact | `packages/ui/src/components/views/files/previews/PdfArtifact.tsx` | `src/ui/pdf-artifact.tsx` | With a PDF viewer (`pdfViewerEnabled` not `false`) the file shows in a `WebView` where React has an `<iframe>`. Without one the pages come from `openPdf` as in React, as white page boxes at React's size with their accessibility label; the page pixels are not drawn, since pdf.js renders into an HTML canvas NSH does not have, and without `openPdf` (React's default lazy-loads pdf.js) the viewer says the file could not be read. Zoom (the four buttons, scroll anchored at the viewport's middle) is ported on `pdfZoom.ts`; `usePdfZoom`'s Ctrl/Cmd+wheel and two-finger pinch, the horizontal scroll of a zoomed page (NSH `Scroll` has one axis) and `IntersectionObserver` page culling are not. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `pdfViewerEnabled` | `navigator.pdfViewerEnabled` (`hasBuiltInPdfViewer`, a DOM global) | `true`, as React's `!== false` reads a missing value: the file shows in a `WebView` |

`openPdf` is React's own prop; its React default (`import('./pdfjs')`, not admitted, needs a DOM canvas) is not ported, so an absent `openPdf` ends in the read-failed message.

## Ported in the unit, not imported

`usePdfZoom` (`hooks/usePdfZoom.ts`, not admitted, reads DOM rects, `querySelector` and wheel and touch events): its zoom state (`zoom`, `pageWidth`, `referenceWidth`, `ceiling`, `zoomAtCenter`) is rebuilt on the admitted `pdfZoom.ts` functions with NSH signals and `ScrollRef.scrollTo`.

## Fixture

The React fixture sets `navigator.pdfViewerEnabled` through a getter whose value a wrapper sets right before each frame's `PdfArtifact` renders, so the viewer frame and the reader frames sit in one page.

The NSH fixture, opened with the host param `unmount=1`, adds an `Unmount` button that removes every frame, and probes `<id>:destroy` from each `openPdf` result, so the behavior test proves React's "destroys the document on unmount" test. Without the param the fixture draws only the shared states.

## Needs from other units

- `action-toolbar`: export `ButtonTooltip` (React's `{ label, side, sideOffset, className, children }`). Until then the unit uses `Tooltip` from `./tooltip` with `side="bottom"` and `sideOffset={6}`, the mapping the codemod gives `ButtonTooltip`.
- `scrollable-overlay`: a `style` (or padding) prop on the scroll element; the unit passes `contentClass="p-2"` for React's `style={{ padding: 8 }}`. The fit width is read from a full-width view inside that padding, so it leaves out the overlay's 6 px scrollbar room as React's `scroller.clientWidth` does.
