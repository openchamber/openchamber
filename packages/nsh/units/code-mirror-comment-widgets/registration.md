# code-mirror-comment-widgets registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CodeMirrorCommentWidgetsFixture } from "./fixtures/code-mirror-comment-widgets";
```

```tsx
  ["code-mirror-comment-widgets", CodeMirrorCommentWidgetsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CodeMirrorCommentWidgetsFixture } from "./code-mirror-comment-widgets";
```

```ts
  ["code-mirror-comment-widgets", CodeMirrorCommentWidgetsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/comments/CodeMirrorCommentWidgets.tsx": {
      "module": "src/ui/code-mirror-comment-widgets.tsx",
      "exports": {
        "buildCodeMirrorCommentWidgets": "buildCodeMirrorCommentWidgets"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Code editor comment widgets | `comments/CodeMirrorCommentWidgets.tsx` (a builder, written by hand) | `src/ui/code-mirror-comment-widgets.tsx`: `buildCodeMirrorCommentWidgets(options)` with React's options: a card after each draft's last line, the edited draft as an input, a new input after a finished selection (normalized whichever way it was dragged), none while dragging or editing | NSH's editor lays out a block at a fixed height (`BlockWidgetDef.height`), where CodeMirror measures React's widget: cards take `COMMENT_CARD_WIDGET_HEIGHT` and inputs `COMMENT_INPUT_WIDGET_HEIGHT` unless the caller passes `cardHeight` / `inputHeight`; `content` is a render function, as NSH's `BlockWidgetDef` asks |
```

## Lifted props

None.

## Needs from other units

- `inline-comment-card`: `InlineCommentCard` with `draft`, `onEdit`, `onDelete`, `testID`, and its rendered height, so `COMMENT_CARD_WIDGET_HEIGHT` can take it.
- `inline-comment-input`: `InlineCommentInput` with `initialText`, `onTextChange`, `fileLabel`, `lineRange`, `isEditing`, `onSave`, `onCancel`, `onCommentFocus`, `testID` (all on the branch), and its rendered height for `COMMENT_INPUT_WIDGET_HEIGHT`.

## Keyboard reveal

Each input widget's `content(onCommentFocus)` passes `onCommentFocus` to its `InlineCommentInput`; the code mirror editor (`createFileKeyboardReveal`) scrolls the focused field above the phone keyboard, React's `useFileMobileKeyboard`.
