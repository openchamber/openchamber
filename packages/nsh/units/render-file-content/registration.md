# render-file-content registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RenderFileContentFixture } from "./fixtures/render-file-content";
  ["render-file-content", RenderFileContentFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RenderFileContentFixture } from "./render-file-content";
  ["render-file-content", RenderFileContentFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/view/renderFileContent.tsx": {
      "module": "src/ui/render-file-content.tsx",
      "exports": { "renderFileContent": "renderFileContent" }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| renderFileContent | `components/views/files/view/renderFileContent.tsx` | `src/ui/render-file-content.tsx`: file selection, loading and artifact authorization, error, canvas and artifact precedence, DiagramEditor remount, JSONC tree, Markdown and HTML previews, read-only rendering and the source editor | Receives the original grouped hook results as paintable NSH elements and renderer functions. The diagram editor ref is a native callback. |
```

## Lifted props

The file document, kind, preview mode, asset authorization, canvas, tab and draft hooks supply the same named fields as React. The host ports their loading, error, canvas, artifact, Markdown, HTML, Shiki and editor contents into the corresponding elements and callbacks. `diagramEditorRef` receives a handle with `getXml()`; its React ref object is a native callback. Translation is provided by NSH's `t` internally.

## Needs from other units

- `diagram-editor`: `DiagramEditor` with `xml`, `onChange` and the `getXml()` ref handle. Desktop draw.io visuals and interaction belong to that dependency.

The React renderer has no adjacent tests. The fixtures share branch inputs, including conflicting conditions that prove selection priority. JSON parse errors are shown by the real JSON viewer. The outer JSON viewer exception fallback is wired on both sides and has no supported file input that forces a component render exception.
