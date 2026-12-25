# selection-comment-input registration

### packages/nsh/harness/Harness.tsx

```ts
import { SelectionCommentInputFixture } from "./fixtures/selection-comment-input";
  ["selection-comment-input", SelectionCommentInputFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SelectionCommentInputFixture } from "./selection-comment-input";
  ["selection-comment-input", SelectionCommentInputFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/SelectionCommentInput.tsx": {
      "module": "src/ui/selection-comment-input.tsx",
      "exports": {
        "SelectionCommentInput": "SelectionCommentInput"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "attachment-2",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_attachment_2 from "./attachment-2.svg";
  "attachment-2": icon_attachment_2,
```

`attachment-2.svg` is committed.

### packages/nsh/DOCUMENTATION.md

```md
| selection-comment-input | `components/chat/message/SelectionCommentInput.tsx` | `src/ui/selection-comment-input.tsx` | The glass pill with the comment editor, the dictation button and the attach button, on React's three-column grid. `useStackedCommentField` is NSH's own: the editor cell's `onLayout` height past 1.5 lines marks the field stacked until the text is cleared, and `commentSendRow` is kept as is. `useFieldHeightMorph` becomes `animateLayout` with the same spring on the box whenever the text, dictation or stacking changes. `useSelectionCommentEditor` runs through the lifted `attachEditor`. Not ported: `stopPropagation` on the cancel button's pointer and touch events (NSH presses do not bubble to the selection popup) and `tabIndex`. React's `preventDefault` on the dictation row's mouse down is the editor's `holdsFocus` while that row is pressed, and the `[&>[role=status]]:me-auto` child selector is `statusClassName` of the dictation button. |
```

## Lifted props

- `imagePaste`: `useCommentImagePaste()` (`components/comments/useCommentImagePaste`, not admitted; the type is imported). Optional; absent, the editor gets none.
- `dictating`: `Boolean(useFieldRecording(fieldKey))` (`lib/dictation/fieldDictation`). Absent, the app's own recording of this field.
- `onTranscript`: `deliverSelectionCommentText(fieldKey, text)` (`components/chat/message/selectionCommentDictation`). Absent, the same call.
- `attachEditor`: `attachSelectionCommentEditor` (`components/chat/message/selectionCommentDictation`) as used by `useSelectionCommentEditor` (`hooks/useSelectionCommentDictation`). Absent, the same call.

## Needs from other units

- `comment-text-editor`: `CommentTextEditor` with `value`, `onChange`, `onSubmit`, `onCancel`, `enterSubmits`, `imagePaste` (optional), `placeholder`, `class`.
- `inline-dictation-button`: `InlineDictationButton` with `fieldKey`, `panelKey`, `showFailureToast`, `onTranscript`, `buttonClass` (React's `buttonClassName`).
