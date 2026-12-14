# comment-text-editor registration

### packages/nsh/harness/Harness.tsx

```tsx
import { CommentTextEditorFixture } from "./fixtures/comment-text-editor";
```

```tsx
  ["comment-text-editor", CommentTextEditorFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { CommentTextEditorFixture } from "./comment-text-editor";
```

```ts
  ["comment-text-editor", CommentTextEditorFixture],
```

### packages/nsh/ui-units.json

```json
    "components/comments/CommentTextEditor.tsx": {
      "module": "src/ui/comment-text-editor.tsx",
      "exports": {
        "CommentTextEditor": "CommentTextEditor"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Comment text editor | `comments/CommentTextEditor.tsx` | `src/ui/comment-text-editor.tsx`: `CommentTextEditor` on `ComposerEditor` (`./composer-editor`) with the comment's language context, focus at the end on mount, Enter or Mod+Enter to save as `shouldSubmitEnter` decides, Escape to cancel, image paste through `imagePaste` | `ref` is a callback with the NSH view, not a DOM ref. `imagePaste.takePastedImages` takes NSH's `PasteEvent` instead of a DOM `DataTransfer`, the only form a paste has in NSH. React's IME guard (`isIMECompositionEvent`, keyCode 229) has no NSH counterpart: NSH's input reports a composition apart from key events. The theme variant of the file icons is `colorScheme()`, which is what `useOptionalThemeSystem()`'s variant follows. The React test `CommentTextEditor.ime.test.tsx` has no counterpart for that reason; its second half (Enter saves) is in the behavior test |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `snippets?: readonly { name, aliases? }[]` | `useSnippetsStore((state) => state.snippets)` (`stores/useSnippetsStore.ts`) | `[]`: no snippet triggers are known |
| `attachedFilenames?: readonly string[]` | `useInputStore((state) => state.attachedFiles)` filenames (`sync/input-store.ts`) | `[]` |
| `fieldPicker?: (editor: { text, getCaret, replaceRange, caretCoords }) => { picker, handleKeyDown, sync }` | `useCommentFieldPicker` (`components/comments/useCommentFieldPicker.tsx`: the snippet and emoji inline pickers, on `useInlinePicker`) | No inline picker |
| `commentKeys?: { returnKeySends, preserveDeferredEnterShift, shouldSubmit(event) }` | `useCommentEnterSubmit(enterSubmits)` (`components/comments/useCommentEnterSubmit.ts`: `useUIStore`'s `isMobile` and `mobileReturnKeySends`, `useHardwareKeyboard`) | The desktop policy: `shouldSubmitEnter` with `isMobile: false` and `enterToSend: enterSubmits` |

## Needs from other units

- composer-editor: this unit uses `ComposerEditor` with React's prop names and these NSH forms: `ref` a callback that receives the `ComposerEditorHandle` (`focus`, `getValue`, `getSelection`, `setSelection`, `replaceRange`, `caretCoords`), `onKeyDown(event: KeyEvent) => boolean` (`true`: handled, the editor does nothing more), `onPaste(event: PasteEvent)` called before the editor inserts the pasted text, `testID`, and `aria-label` as the field's accessibility label. Key events are not reported while an input method composes.
