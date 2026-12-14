# assistant-message-action-buttons registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AssistantMessageActionButtonsFixture } from "./fixtures/assistant-message-action-buttons";
```

```tsx
  ["assistant-message-action-buttons", AssistantMessageActionButtonsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AssistantMessageActionButtonsFixture } from "./assistant-message-action-buttons";
```

```ts
  ["assistant-message-action-buttons", AssistantMessageActionButtonsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/body/AssistantMessageActionButtons.tsx": {
      "module": "src/ui/assistant-message-action-buttons.tsx",
      "exports": {
        "AssistantMessageActionButtons": "AssistantMessageActionButtons"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-left-right",
```

```json
  "image-download",
```

```json
  "volume-up",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; the SVG files are committed.

```ts
import icon_arrow_left_right from "./arrow-left-right.svg";
import icon_image_download from "./image-download.svg";
import icon_volume_up from "./volume-up.svg";
```

```ts
  "arrow-left-right": icon_arrow_left_right,
  "image-download": icon_image_download,
  "volume-up": icon_volume_up,
```

## packages/nsh/DOCUMENTATION.md

```md
| AssistantMessageActionButtons | `components/chat/message/body/AssistantMessageActionButtons.tsx` | `src/ui/assistant-message-action-buttons.tsx`: an assistant message's action row: copy link, copy, review transfer (spinner while it runs), save as image (spinner while saving), read aloud (stop while playing; tooltip names the voice provider), and the extra actions; outside the mini chat only, except copy and link; disabled and dimmed without copyable text | `onShareImage` takes no source element: React finds the message's `[data-message-text-export-source]` element in the DOM for the image; the NSH host renders the image from its own message state. `onPointerDown` stop-propagation and the click `preventDefault` have no counterpart (NSH presses do not bubble to the row). `React.memo` has no counterpart. The provider names in the read-aloud tooltip ("Browser", "OpenAI", "Custom", "Say") are literals, as in React. The chat surface mode and the message TTS are lifted props (see registration.md); the TTS settings come from `useConfigStore` through the state binding |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `chatSurfaceMode?: "default" \| "mini-chat" \| "peek"` (default `"default"`) | `useChatSurfaceMode()` (`ChatSurfaceContext`) |
| `tts?: { isPlaying, play(text), stop() }` (without it read aloud does nothing) | `useMessageTTS(ttsReadingKey)` (`hooks/useMessageTTS`) |

`MessageExtraAction` is declared in the unit with an NSH element for its icon (React's type in `messageBodyProps.ts` uses `React.ReactNode`).

## Needs from other units

- `assistant-copy-button` (not written yet): `AssistantCopyButton` with `hasCopyableText`, `isTouchContext`, `onCopyMessage`.
- `copy-message-link-button` (not written yet): `CopyMessageLinkButton` with `onCopyLink`.
- `message-extra-action-buttons` (not written yet): `MessageExtraActionButtons` with `actions` (`{ id, label, icon, onSelect }[]`).
