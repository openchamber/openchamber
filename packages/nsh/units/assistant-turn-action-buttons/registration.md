# assistant-turn-action-buttons registration

### packages/nsh/src/ui/icons/names.json

```json
  "chat-forward",
  "chat-new",
  "pushpin-2",
  "pushpin-2-fill",
  "volume-up",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_chat_forward from "./chat-forward.svg";
import icon_chat_new from "./chat-new.svg";
import icon_pushpin_2 from "./pushpin-2.svg";
import icon_pushpin_2_fill from "./pushpin-2-fill.svg";
import icon_volume_up from "./volume-up.svg";
  "chat-forward": icon_chat_forward,
  "chat-new": icon_chat_new,
  "pushpin-2": icon_pushpin_2,
  "pushpin-2-fill": icon_pushpin_2_fill,
  "volume-up": icon_volume_up,
```

### packages/nsh/harness/Harness.tsx

```tsx
import { AssistantTurnActionButtonsFixture } from "./fixtures/assistant-turn-action-buttons";
  ["assistant-turn-action-buttons", AssistantTurnActionButtonsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { AssistantTurnActionButtonsFixture } from "./assistant-turn-action-buttons";
  ["assistant-turn-action-buttons", AssistantTurnActionButtonsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/body/AssistantTurnActionButtons.tsx": {
      "module": "src/ui/assistant-turn-action-buttons.tsx",
      "exports": {
        "AssistantTurnActionButtons": "AssistantTurnActionButtons"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Assistant turn action buttons | `chat/message/body/AssistantTurnActionButtons.tsx` | `src/ui/assistant-turn-action-buttons.tsx`: an assistant turn's footer buttons: copy, stop speaking, the branch menu (fork here, new session, ask other models, new multi-run), pin to context (pressed while pinned, disabled while pending), the more-actions menu of `FooterSheetAction`s, and the ask-other-models dialog | `onPointerDown` stopping propagation has no counterpart (an NSH press does not reach the message row); `!bg-transparent` important overrides are plain `bg-transparent`. `FooterSheetAction.icon` is an NSH element |
```

## Saving an answer as an image

`TranscriptRowActions` takes `image`, the resolved target and the action, from `src/app/chat/answer-image.tsx`. That module draws the turn's text in a hidden `MarkdownContent` with `purpose="image"`, and `src/host/view-image.ts` turns the drawn page elements into a PNG. This works only in a browser, so elsewhere the action stays disabled.

The picture is as wide as the answer's row, as in React, and grows for a table that scrolls in the chat, so no column is cut off. NSH places boxes at fixed coordinates, so uncovering the table's scroller and the boxes around it is enough; nothing is laid out again.

`copyPng` calls the page's own clipboard. NSH's `Clipboard.writeImage` does not report a refused copy, and React shows a warning or an error for it. Copying runs before the download, in React's order.

## Lifted props

None.

## Needs from other units

- assistant-copy-button: `AssistantCopyButton({ hasCopyableText, isTouchContext, onCopyMessage })`.
- ask-other-models-dialog: `AskOtherModelsDialog({ session, turnUserMessageId, open, onOpenChange })`.
