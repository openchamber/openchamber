# Reverted messages strip registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RevertedMessagesStripFixture } from "./fixtures/reverted-messages-strip";
  ["reverted-messages-strip", RevertedMessagesStripFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RevertedMessagesStripFixture } from "./reverted-messages-strip";
  ["reverted-messages-strip", RevertedMessagesStripFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/RevertedMessagesStrip.tsx": {
      "module": "src/ui/reverted-messages-strip.tsx",
      "exports": {
        "RevertedMessagesStrip": "RevertedMessagesStrip"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-go-back",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
  "arrow-go-back": icon_arrow_go_back,
```

## packages/nsh/DOCUMENTATION.md

```md
| Reverted messages strip | `chat/RevertedMessagesStrip.tsx` | `src/ui/reverted-messages-strip.tsx`: staged prompts, expandable previews, restore and restore-all feedback | The host supplies staged previews, take-back visibility and the restore action. Native input owns press focus and scroll chaining. |
```

## Lifted props

- `revertMessageID` and `items` represent the directory-scoped selection from `sync/sync-context.tsx` and `components/chat/revertedMessageDockState.ts`. The host supplies the marker and visible preview items in transcript order. With no marker or no items, the strip is absent.
- `items[].text` is the projected preview from `components/chat/lib/attachSyntheticContext.ts`, `components/chat/lib/messagePreview.ts`, `lib/source-control/providers/registry.ts`, `lib/attachmentIdentity.ts`, and `lib/opencode/subagent-run.ts`. The host supplies locale-aware, single-line previews. An empty preview uses the strip's translated fallback.
- `takenBack` represents `sync/revert-bar-visibility.ts`. It defaults to false.
- `clearStagedRevert` represents `sync/session-actions.ts`. It receives the session ID; the host updates the staged marker after a successful restore. Without the action, the strip cannot restore.

## Needs from other units

- The landed `Button` has no disclosure state or controls relation. The disclosure uses a native pressable view with `accessibilityState.expanded` and `accessibilityControls`; Restore uses `Button`.
