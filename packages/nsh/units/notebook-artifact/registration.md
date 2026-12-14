# notebook-artifact registration

## packages/nsh/harness/Harness.tsx

```tsx
import { NotebookArtifactFixture } from "./fixtures/notebook-artifact";
```

```tsx
  ["notebook-artifact", NotebookArtifactFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { NotebookArtifactFixture } from "./notebook-artifact";
```

```ts
  ["notebook-artifact", NotebookArtifactFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/previews/NotebookArtifact.tsx": {
      "module": "src/ui/notebook-artifact.tsx",
      "exports": {
        "NotebookArtifact": "NotebookArtifact"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Notebook artifact | `views/files/previews/NotebookArtifact.tsx` (size from the shared `artifactMeta.ts`) | `src/ui/notebook-artifact.tsx`: the notebook parsed with React's zod schema, the meta bar with cell count and size, markdown cells and code cells through `SimpleMarkdownRenderer`, outputs as text without ANSI colors, error tracebacks, PNG or JPEG images, HTML in a web view; an unreadable notebook says so | `overflow-x-auto` on output text (it wraps, as React's `pre-wrap` does); the HTML output's frame document is a lifted prop (`htmlOutputDocument`, React's `officeFrameDocument` from `officeFrame.ts`, not admitted: its test imports happy-dom); absent, the output's own HTML. No interactions: the unit has no control of its own |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `htmlOutputDocument` | `officeFrameDocument(html)` (`components/views/files/previews/officeFrame.ts`); absent, the output's HTML as it is |

## Needs from other units

- `markdown-renderer`: `SimpleMarkdownRenderer` with `content`, `class` (React's `className`, here `typography-markdown-body`) and `enableFileReferences`.

## Fix pass

The `notebook-artifact-outputs` state covers the output branches the base notebook did not: an error without a traceback (`ename: evalue`), a JPEG image, an HTML output (React's sandboxed `iframe`, NSH's `WebView`; NSH shows the HTML without `officeFrameDocument`'s wrapper unless `htmlOutputDocument` is given) and a display output with no data (an empty text block). The notebook has no interactive controls, so there is no `interactions.json`.
