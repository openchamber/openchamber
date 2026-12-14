# render-file-source-editor registration

`renderFileSourceEditor` is a render helper (codemod: cannot), written by hand: the same function name and argument object, returning NSH elements.

## packages/nsh/harness/Harness.tsx

```
import { RenderFileSourceEditorFixture } from "./fixtures/render-file-source-editor";
  ["render-file-source-editor", RenderFileSourceEditorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { RenderFileSourceEditorFixture } from "./render-file-source-editor";
  ["render-file-source-editor", RenderFileSourceEditorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/view/renderFileSourceEditor.tsx": {
      "module": "src/ui/render-file-source-editor.tsx",
      "exports": {
        "renderFileSourceEditor": "renderFileSourceEditor"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| File source editor (render helper) | `views/files/view/renderFileSourceEditor.tsx` | `src/ui/render-file-source-editor.tsx` on `document-symbols-panel` and `file-position-editor`: the editor with its symbols panel, read-only when the file cannot be edited, vim mode, search, the ordered line highlight, the view lifecycle (git baseline, ready count, keyboard nudge on the next frame), and the pending-navigation mask with its spinner and message | `editorWrapperRef` is not attached (no DOM wrapper to measure); the mask hides the editor with `opacity-0` and leaves it out of the accessibility tree (React's `invisible`). `key={filePositionKey}` (remounting the editor per position) is not ported: `positionKey` is passed, and a caller that needs a fresh editor renders the helper under its own key |
```

## Lifted props

- `markDetachableEditor?: () => () => void` — `DetachableEditorMarker` (`components/layout/zoneInteractiveContext`, not admitted): counts the mounted detachable editors. Absent: nothing is counted.

## Needs from other units

- `document-symbols-panel`: `DocumentSymbolsPanel` (`open`, `onOpenChange`, `onSelectSymbol`, `onFocusEditor`), driven through the native `EditorRef` in `editorViewRef` (a symbol puts the caret at its start and centers it). `symbols` is not passed yet: React reads them from the CodeMirror state, and the native editor has no symbol source, so the panel shows its empty message.
- `use-file-preview-rendering` (on the branch): `blockWidgets()`, the NSH `BlockWidgetDef[]` of `code-mirror-editor` (block content takes the editor's `onCommentFocus`). The files view passes it as `filePreviewRendering.blockWidgets`.
- `file-position-editor`: `FilePositionEditor` (`positionKey`, `detached`, `value`, `onChange`, `readOnly`, `class`, `blockWidgets` (NSH `BlockWidgetDef[]`, forwarded to `CodeMirrorEditor`), `onViewReady` with the native `EditorRef`, `onViewDestroy`, `enableSearch`, `searchOpen`, `onSearchOpenChange`, `highlightLines`). The editor extensions are the ported `useFileEditorExtensions().editorExtensions` (language, soft wrap, font size, folding, indent guides, auto close, decorations, diagnostics, definition requests), spread as the editor's own props. The native editor has no vim mode and no line-number gutter configuration yet, so React's `vimMode` and `lineNumbersConfig` are not passed.
- `mobileKeyboard` is optional: the native editor keeps its caret and a focused comment field above the keyboard itself (`createFileKeyboardReveal` in the code mirror editor); a caller's nudge still runs once the view is ready.

## Focus

The editor's outer view sets `editor.editorWrapperRef` and spreads `editor.editorFocusProps` when given, as React's wrapper div does, so `useFileKeybinds` knows when the source editor holds the focus (Cmd/Ctrl+S, find).
