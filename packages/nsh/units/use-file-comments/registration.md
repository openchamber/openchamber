# use-file-comments registration

The codemod cannot translate this module (a hook returning JSX), so the unit is written by hand: `src/ui/use-file-comments.tsx` exports `useFileComments`.

## packages/nsh/harness/Harness.tsx

```tsx
import { UseFileCommentsFixture } from "./fixtures/use-file-comments";
```

```tsx
  ["use-file-comments", UseFileCommentsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UseFileCommentsFixture } from "./use-file-comments";
```

```ts
  ["use-file-comments", UseFileCommentsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/view/useFileComments.tsx": {
      "module": "src/ui/use-file-comments.tsx",
      "exports": {
        "useFileComments": "useFileComments"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| useFileComments | `views/files/view/useFileComments.tsx` | `src/ui/use-file-comments.tsx`: the hook runs once per owner; its inputs are read through getters (`fileDocument.fileContent`, `tabs.selectedFile`, `isMobile`, `visible`) and its result's changing fields are getters (`lineSelection`, `commentText`, `editingDraftId`, `filesLineDrafts`, `isDragging`, `lineNumbersConfig`, `wholeFileCommentPanel`). Clearing the line selection, comment and draft on a file change, the comment controller's selection follow, the save that keeps the selection when nothing was stored, the whole-file comment panel in a `ScrollableOverlay`, and the mobile editor selection collapse are ported | The inline comment controller, the line number drag selection and the click outside are props (Lifted props in `units/use-file-comments/registration.md`). `setLineSelection` takes a value, not an updater (every caller passes a value). On mobile, the browser's DOM selection is not cleared: NSH has no DOM selection, only the editor's own selection is collapsed. `markdownPreviewRef` holds a `ViewRef` |
```

## Lifted props

| Param | Stands for |
|---|---|
| `inlineCommentController?: (options: InlineCommentControllerOptions) => InlineCommentController` | `useInlineCommentController` of `components/comments/useInlineCommentController.ts` (not in shared-modules.json, no unit). Absent: a local controller that keeps the selection, comment text and the draft being edited, has no drafts, and stores nothing (`saveComment` returns `false`), since the inline comment draft store is not admitted |
| `lineNumberDragSelection?: (options: LineNumberDragSelectionOptions) => LineNumberDragSelection` | `useLineNumberDragSelection` of `components/comments/useLineNumberDragSelection.ts` (not in shared-modules.json, no unit; it drives CodeMirror's DOM gutter). Absent: never dragging, an empty line numbers config, no drag release click |
| `subscribeOutsidePress?: (handler: () => void) => () => void` | The `document` click listener with its filters (`[data-comment-input]`, `[data-comment-card]`, `.cm-gutterElement`, sonner toasts): the owner calls `handler` for a press outside those. Subscribed 100 ms after a selection or an edit starts, as React's. Absent: a press outside never clears the selection |

## Needs from other units

- `use-whole-file-comment` (`./use-whole-file-comment`, not written yet): `useWholeFileComment({ fileLabel, source })` returning `{ toggle, isOpen, cards, editor }`. This unit passes `fileLabel` as a getter, so it follows the selected file when the hook reads it in a reactive scope.
- `use-code-selection-comment` (`./use-code-selection-comment`, not written yet): `useCodeSelectionComment({ filePath, scope })` returning `{ extension, menu }`, both arguments passed as getters.

## Fix pass

- New states in both fixtures: `use-file-comments-selected` (a line selection set by the owner after mount) and `use-file-comments-typed` (a selection with translated comment text). Both fixtures now show the comment text and the line draft count, and add "Type comment" and "Cancel comment" controls.
- The NSH fixture passes `subscribeOutsidePress` and calls every subscriber after each press in the fixture, as React's `document` click listener sees every click there, so a press outside clears an empty comment's selection in both fixtures.
- The React fixture has no session or directory, so React's `saveComment` stores nothing (no draft target) and returns `false`; the NSH default controller returns `false` too, and the states compare on that.
- interactions.json: typing, saving with text, cancelling, a press outside a selected state.
- Behavior test: initial selection/text/draft count per state, the 100 ms outside-press delay, cancel then clear, unsaved comment keeping text and selection, no file never stored. The earlier "cannot be stored keeps the selection" case without text was removed: with the outside press wired its result depends on the 100 ms timing, in React too.
- No React tests exist for this hook.
