# file-preview-comment-menu registration

Each state is its own fixture unit (the popup sits over the window): one `FilePreviewCommentMenuFixture` under every state id. The React fixture selects the line with a DOM range so the real selection listener opens the popup.

## packages/nsh/harness/Harness.tsx

```
import { FilePreviewCommentMenuFixture } from "./fixtures/file-preview-comment-menu";
  ["file-preview-comment-menu", FilePreviewCommentMenuFixture],
  ["file-preview-comment-menu-none", FilePreviewCommentMenuFixture],
  ["file-preview-comment-menu-rtl", FilePreviewCommentMenuFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { FilePreviewCommentMenuFixture } from "./file-preview-comment-menu";
  ["file-preview-comment-menu", FilePreviewCommentMenuFixture],
  ["file-preview-comment-menu-none", FilePreviewCommentMenuFixture],
  ["file-preview-comment-menu-rtl", FilePreviewCommentMenuFixture],
```

## packages/nsh/ui-units.json

```json
    "components/comments/FilePreviewCommentMenu.tsx": {
      "module": "src/ui/file-preview-comment-menu.tsx",
      "exports": {
        "FilePreviewCommentMenu": "FilePreviewCommentMenu"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| File preview comment menu | `comments/FilePreviewCommentMenu.tsx` | `src/ui/file-preview-comment-menu.tsx` on `selection-comment-popup` and `inline-comment-input`: the popup at a text selection, comment mode with the selection highlighted and the line range resolved from the file's text (`resolveLineRange`, exported for tests), the draft saved as a file quote, the no-room toast, the chat input focused after a save | NSH has no document selection: the selected text, its anchor point and highlight rectangles come in as `selection` (React reads `selectionchange` inside `containerRef`, which is therefore not a prop here). Closing on a press outside an empty comment and type-to-comment (a printable key opening comment mode) need window pointer and key events NSH does not give a unit. Highlight rectangles do not follow scrolling: the host passes new ones. The highlight is `bg-interactive-selection/40` for `.oc-chat-comment-rect`. Fixture note: the NSH anchor and rectangles are fixed points, not measured from the text |
```

## Lifted props

- `selection?: { text, anchor, rects } | null` — `window.getSelection()` with `selectionchange`, `collectSelectionOverlayRects` (`lib/selectionOverlayRects`, not admitted). Absent: no popup.
- `addDraft?: (draft) => string | null` — `useInlineCommentDraftStore.addDraft` bound to `useComposerDraftTarget(useEffectiveDirectory())` (store and hooks not admitted). Absent: saving closes the popup without a draft, as React does without a target.
- `clearSelection?: () => void` — `window.getSelection()?.removeAllRanges()`.
- `focusChatInput?: () => void` — `focusChatInput` (`chat/composer/editor/dom`).
- `isMobile?: boolean` — `useDeviceInfo().isMobile`, passed to the comment field.

## Needs from other units

- `selection-comment-popup` (not written yet): `SelectionCommentPopup` (`anchor`, `commentMode`, `commentInput`, `highlightOverlay`, `onComment`, `testID`); `menuRef` is not passed.
- `inline-comment-input` (written: `write/inline-comment-input`): `InlineCommentInput` with its lifted `isMobile`.
