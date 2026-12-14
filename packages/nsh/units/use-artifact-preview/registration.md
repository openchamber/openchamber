# use-artifact-preview registration

The codemod cannot draft a hook; these lines are written by hand.

### packages/nsh/harness/Harness.tsx

```tsx
import { UseArtifactPreviewFixture } from "./fixtures/use-artifact-preview";
  ["use-artifact-preview", UseArtifactPreviewFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UseArtifactPreviewFixture } from "./use-artifact-preview";
  ["use-artifact-preview", UseArtifactPreviewFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/files/view/useArtifactPreview.tsx": {
      "module": "src/ui/use-artifact-preview.tsx",
      "exports": {
        "useArtifactPreview": "useArtifactPreview"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| useArtifactPreview | `views/files/view/useArtifactPreview.tsx` | `src/ui/use-artifact-preview.tsx`: picks the file view's preview: image (with fullscreen), PDF, audio or video, font, archive, data or delimited table (within the data limit), office document (within 30 MB, saved back when the workspace allows it), the binary fallback with the too-large note, notebook and table views, the Mermaid preview with its fallback; the loading state (or an empty view when suppressed) and the read-failure state with Retry | `React.lazy`/`Suspense` around the table, data and office previews (NSH has no suspension; the boundary stays); the archive's remount on a new content revision (`key`); the arguments are typed by the fields used, since the hooks that produce them are other units |
```

## Lifted props

None: the arguments are React's.

## Needs from other units

- `image-artifact`, `pdf-artifact`, `media-artifact`, `font-artifact`, `archive-artifact`, `data-file-artifact`, `office-artifact`, `binary-artifact`, `notebook-artifact`, `table-artifact`, `markdown-renderer` (`SimpleMarkdownRenderer`) with React's props; `use-file-assets` for the shapes of `binaryFileActions`, `downloadButton` and the byte loaders.
