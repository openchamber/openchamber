# queued-messages-strip registration

## packages/nsh/harness/Harness.tsx

```tsx
import { QueuedMessagesStripFixture } from "./fixtures/queued-messages-strip";
```

```tsx
  ["queued-messages-strip", QueuedMessagesStripFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { QueuedMessagesStripFixture } from "./queued-messages-strip";
```

```ts
  ["queued-messages-strip", QueuedMessagesStripFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/QueuedMessagesStrip.tsx": {
      "module": "src/ui/queued-messages-strip.tsx",
      "exports": {
        "QueuedMessagesStrip": "QueuedMessagesStrip"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "draggable",
  "edit",
  "send-plane",
  "target-fill",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_draggable from "./draggable.svg";
import icon_edit from "./edit.svg";
import icon_send_plane from "./send-plane.svg";
import icon_target_fill from "./target-fill.svg";
import icon_time from "./time.svg";
```

```ts
  "draggable": icon_draggable,
  "edit": icon_edit,
  "send-plane": icon_send_plane,
  "target-fill": icon_target_fill,
  "time": icon_time,
```

The SVG files are committed.

## packages/nsh/DOCUMENTATION.md

```md
| Queued messages strip | `chat/QueuedMessagesStrip.tsx` | `src/ui/queued-messages-strip.tsx`: one message as its own row (clock, goal mark, preview with attachment chips and count, the captured agent while the composer is on another, edit, send or "reconnect to send", remove); several as a count that expands and collapses through `useUIStore.messageQueueExpanded` into rows with drag handles; a handle dragged 8 pt or more moves the row and drops it on the nearest row, capturing the pending item at the start as React does | The queue store (`stores/messageQueueStore`), `useAgentColors` and `useChatActionUnavailable` are not shared: lifted props. `@dnd-kit` is a pan on the handle measuring rows by their layout (no sensors, no 200 ms touch delay); `onMouseDown` `preventDefault` that keeps the composer's focus has no counterpart (NSH buttons do not take focus from an input on press); `aria-controls` and the list's `id` have no counterpart |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `queuedMessages?: QueuedMessage[]` | `useMessageQueueStore.queuedMessages[getMessageQueueKey(target)]` of `@/stores/messageQueueStore` |
| `removeFromQueue?: (target, messageId) => void` | `useMessageQueueStore.removeFromQueue` |
| `reorderQueue?: (target, fromId, toId, drag?) => void` | `useMessageQueueStore.reorderQueue`; without it the handles do not drag |
| `capturePendingQueueItem?: (target, messageId) => PendingQueueItem \| undefined` | `useMessageQueueStore.capturePendingQueueItem`, called when a drag starts |
| `offline?: boolean` | `useChatActionUnavailable()` of `@/components/connection/connectionRecovery` |
| `agentColorClass?: (agentName) => string \| undefined` | `useAgentColors()` of `@/hooks/useAgentColors` (`createAgentColorResolver` over the theme): the agent's color as its text class (`text-status-success` for `build`, `text-syntax-*` for the others) |

## Needs from other units

- `attachment-citation-chips`: `withAttachmentChips(text, filenames, keyPrefix)` returning what an NSH `Text` holds (strings and chip runs).

## Fixture notes

Both fixtures start with the queue collapsed (`useUIStore.messageQueueExpanded = false`); expanding one strip expands every strip with several messages, as the store is global in both. The React fixture fills `useMessageQueueStore` per state's target and wraps the strip in the theme context (`LogoProviders`) so `useAgentColors` resolves; only `build` is a captured agent, whose color React fixes to `--status-success`. Attachments need `File` objects, so they are not a state. The offline look comes from a global store in React (`useConnectionRecoveryStore.actionsUnavailable`), so both fixtures carry a `queued-fixture-offline` button that toggles it for every strip (the store in React, the `offline` prop in NSH); `interactions.json` reaches it as `queued-strip-offline`.
