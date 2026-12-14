# markdown-body-components registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ExportSafeImageFixture } from "./fixtures/markdown-body-components";
```

```tsx
  ["markdown-body-components", ExportSafeImageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ExportSafeImageFixture } from "./markdown-body-components";
```

```ts
  ["markdown-body-components", ExportSafeImageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/markdown/MarkdownBodyComponents.tsx": {
      "module": "src/ui/markdown-body-components.tsx",
      "exports": {
        "ExportSafeImage": "ExportSafeImage",
        "ExportSafeVideo": "ExportSafeVideo",
        "ExportSafeSource": "ExportSafeSource",
        "MarkdownBodyParagraph": "MarkdownBodyParagraph",
        "MarkdownStrong": "MarkdownStrong",
        "MarkdownListItem": "MarkdownListItem",
        "MarkdownSummary": "MarkdownSummary"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| MarkdownBodyComponents | `components/chat/markdown/MarkdownBodyComponents.tsx` | `src/ui/markdown-body-components.tsx`: the markdown renderer's element overrides: in an export (`purpose` copy or image) images and videos become their alt, title or file name, sources disappear, and a paragraph holding only a bare video link becomes the video's file name; otherwise media and paragraphs go to `markdown-media` (a paragraph holding block code stays a plain paragraph); strong text (bold, `markdown-bold` color), list items and disclosure summaries with the turning arrow | The `data-oc-media-source` / `data-oc-media-label` attributes the copy exporter reads from the DOM have no NSH counterpart (no DOM export). The hast node types are declared in the unit (NSH cannot resolve the `hast` package); `hastString` is the one-line string check on `href`. The presentation context's `purpose` and the parent `<details>`'s `open` are props. `dir="auto"` on list items is NSH's per-paragraph direction. `defaultComponents.p` (streamdown) is a wrapping row |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `purpose?: "copy" \| "image"` on the media and paragraph components | `useMarkdownPresentation().purpose` (`components/chat/markdown/MarkdownPresentationContext`, not in `shared-modules.json`) |
| `open?: boolean` on `MarkdownSummary` | the `open` attribute of the parent `<details>` that turns the arrow (`details[open] > summary > [data-oc-disclosure-icon]` in `design-system.css`) |
| `onOpenChange?: (open: boolean) => void` on `MarkdownSummary` | the native toggle of the parent `<details>` when its summary is pressed or activated with Enter or Space; the owner of the details flips `open` |

## Needs from other units

- `markdown-media` (not written yet): `MarkdownImage`, `MarkdownVideo`, `MarkdownSource`, `MarkdownParagraph` with React's props (`src`, `alt`, `title`, `node`, `data-oc-media-source`, children).

## Fixture

States cover every branch: in an export (`purpose` copy or image) an image by alt, by file name and by its original source (`data-oc-media-source` over a resolved `blob:`), a video by title, file name and original source, a source dropped, a paragraph holding only a bare video link, one holding only a non-video link, and a plain one; outside an export an image, a video, a source, a plain paragraph and one holding block code, handed to `markdown-media`; strong text, list items (LTR and RTL) and summaries closed, open and RTL. The NSH fixture keeps each summary's `open` in a signal, so pressing it toggles as the React `<details>` does (`interactions.json`).
