# chat-quote-mark-popover registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ChatQuoteMarkPopoverFixture } from "./fixtures/chat-quote-mark-popover";
  ["chat-quote-mark-popover", ChatQuoteMarkPopoverFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChatQuoteMarkPopoverFixture } from "./chat-quote-mark-popover";
  ["chat-quote-mark-popover", ChatQuoteMarkPopoverFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/ChatQuoteMarkPopover.tsx": {
      "module": "src/ui/chat-quote-mark-popover.tsx",
      "exports": {
        "ChatQuoteMarkPopover": "ChatQuoteMarkPopover"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "pencil",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `src/ui/icons/pencil.svg` is committed.

```ts
import icon_pencil from "./pencil.svg";
  "pencil": icon_pencil,
```

### packages/nsh/DOCUMENTATION.md

```md
| Chat quote mark popover | `chat/message/ChatQuoteMarkPopover.tsx` | `src/ui/chat-quote-mark-popover.tsx`: the glass popover over a quoted selection, below it near the top of the window and above it otherwise, centered and kept 12 pt from the edges: the comment with Edit and Remove, or the comment field (the draft reset from the comment when editing starts, Return saves, Escape leaves, the inline dictation button and the emoji picker, Save disabled while dictating, a no-room toast when the save is refused) | NSH's `Popover` places it against an `anchor` view (`anchorRect` places a non-interactive anchor in its parent when none is given; DOM rects are viewport coordinates); `portalTarget` and `ref` (the overlay layer hosts it); `useFieldHeightMorph`; the dictation row moves above the field while dictating instead of the CSS grid rows |
```

## Lifted props

- `anchor?: ViewRef` stands for the DOM rect's element: NSH places popups against views.
- `emojiPicker` stands for `useEmojiPicker(inputRef, editing)` (`components/emoji/useEmojiPicker.tsx`).
- `enterSubmits` stands for `useCommentEnterSubmit()` (`components/comments/useCommentEnterSubmit.ts`). Absent: Return saves, as on the desktop.
- `dictating`, `stacked`, `fieldKey` stand for `useQuoteCommentEditor` (`hooks/useQuoteCommentEditor.ts`: the field's recording and its stacked layout). Absent: not dictating, not stacked, a generated key.

## Needs from other units

- `inline-dictation-button`: `InlineDictationButton` with React's props.
- `row-tooltip`: export `HoverTooltip` (`label`, `side`); the popover uses `Tooltip` until then.
