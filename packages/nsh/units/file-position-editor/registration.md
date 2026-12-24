## packages/nsh/harness/Harness.tsx

```tsx
import { FilePositionEditorFixture } from "./fixtures/file-position-editor";
  ["file-position-editor", FilePositionEditorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { FilePositionEditorFixture } from "./file-position-editor";
  ["file-position-editor", FilePositionEditorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/view/FilePositionEditor.tsx": {
      "module": "src/ui/file-position-editor.tsx",
      "exports": {
        "FilePositionEditor": "FilePositionEditor"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| File position editor | `packages/ui/src/components/views/files/view/FilePositionEditor.tsx` | `src/ui/file-position-editor.tsx` | Native editor scroll offsets replace CodeMirror's DOM scroll effects. CodeMirror-specific extensions, gutter configuration, Vim mode, and editor-internal styling and search controls belong to the editor unit. `FilePositionEditor` has no React tests of its own. |
```

## Lifted props

`label` optionally names the native editor; it defaults to the unnamed React textbox. No app stores or hooks are lifted.

## Needs from other units

- The landed `code-mirror-editor` takes native `decorations`, `lineNumbers`, and block widgets. It has no equivalents for CodeMirror `extensions`, `lineNumbersConfig`, or `vimMode`.
- The editor needs shared test IDs and matching accessible names for the search controls and rendered lines. The native editor also draws its own gutter, text and scrollbar. The fixtures leave those controls and their styling to the real editors.
- Native scroll restoration uses the public `scrollOffset`/`setScrollOffset` API. CodeMirror's effect anchors the viewport to a document position; past edits or a change in wrapping can move that anchor independently of a pixel offset.
