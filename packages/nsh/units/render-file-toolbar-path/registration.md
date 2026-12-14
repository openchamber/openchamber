# render-file-toolbar-path registration

The codemod cannot draft a render helper; these lines are written by hand.

### packages/nsh/harness/Harness.tsx

```tsx
import { RenderFileToolbarPathFixture } from "./fixtures/render-file-toolbar-path";
  ["render-file-toolbar-path", RenderFileToolbarPathFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { RenderFileToolbarPathFixture } from "./render-file-toolbar-path";
  ["render-file-toolbar-path", RenderFileToolbarPathFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/files/view/renderFileToolbarPath.tsx": {
      "module": "src/ui/render-file-toolbar-path.tsx",
      "exports": {
        "renderFileToolbarPath": "renderFileToolbarPath"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| renderFileToolbarPath | `views/files/view/renderFileToolbarPath.tsx` | `src/ui/render-file-toolbar-path.tsx`: the file toolbar's path: nothing, the plain path label, or a button that copies the path (the copy icon on hover or focus, a check once copied) with its tooltip | The clipboard and file kinds arguments are typed by the two fields used (`useFileClipboard`, `useFileKinds` are other units' hooks); `testID` is an extra argument |
```

## Lifted props

None.

## Needs from other units

- `file-path-label`: `FilePathLabel` with React's props (`path`, `className`, `title`, `trailing`).
- `action-toolbar`: `TooltipLabelWithShortcut` is used as landed.
