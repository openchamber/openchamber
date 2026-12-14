# note-editor registration

### packages/nsh/harness/Harness.tsx

```tsx
import { NoteEditorFixture } from "./fixtures/note-editor";
  ["note-editor", NoteEditorFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { NoteEditorFixture } from "./note-editor";
  ["note-editor", NoteEditorFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/project-context/NoteEditor.tsx": {
      "module": "src/ui/note-editor.tsx",
      "exports": {
        "NoteEditor": "NoteEditor"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Note editor | `session/project-context/NoteEditor.tsx` | `src/ui/note-editor.tsx` uses `nsh/base`'s `Editor`. It shows Markdown marks on the focused selection's lines, formats the remaining lines from the caller's syntax, and reports the full Markdown on change. | NSH owns editing and scrolling. It has no spellcheck option or pre-edit filter; the port restores the last accepted text after an over-limit edit, so the native undo history can include the restoration. |
```

## Lifted props

- `markdownSyntax`: the Lezer Markdown syntax ranges and highlight runs for the current text. The caller supplies the parse result from `createNoteSyntaxParser` (`src/ui/note-editor.syntax.ts`), which runs `@lezer/markdown` with the extensions of React's `markdownLanguage`, reuses the previous tree after an edit, and maps the highlight tags to the classes of React's `noteHighlight`; the notes section and the NSH fixture each keep one parser per editor. Missing syntax, including syntax for a prior value, leaves text visible and editable without decorations, as an empty parse does in React.

## Needs from other units

- `AttachedOverlayScrollbar` requires a scroll target it can attach to. Native `Editor` draws its own scrollbars and has no scroll view ref to pass to that unit.
- `Editor` owns the native keymap. CodeMirror's syntax-aware commands, including list continuation on Enter and markup deletion on Backspace, need the Markdown editing commands admitted separately. The note section owns Escape-to-close and saving on blur.
- CodeMirror exposes the whole editor's DOM text, while NSH emits separate internal text rows and replacement labels with no row test-ID API. The layout assertion checks the frames and editor boxes; the behavior checks verify preview text and callback values. A glyph-level comparison needs editor text fragments in the unit dump.

## React tests

- `NoteEditor.test.tsx`, "reads as formatted text": compares its exact rendered lines, including bullets, against the React body.
- `NoteEditor.test.tsx`, "the line being edited shows its markers": checks the focused line's Markdown, the other lines' preview and the complete `onChange` value after inserting a line.
- `ProjectNotesTodoPanel.test.tsx` exercises the parent section's save scheduling, peer updates and retry logic. The editor tests cover the full draft value and blur signal that those paths use; persistence belongs to the parent unit.
