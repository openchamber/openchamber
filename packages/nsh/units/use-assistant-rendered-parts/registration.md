# use-assistant-rendered-parts registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AssistantRenderedPartsFixture } from "./fixtures/use-assistant-rendered-parts";
  ["use-assistant-rendered-parts", AssistantRenderedPartsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AssistantRenderedPartsFixture } from "./use-assistant-rendered-parts";
  ["use-assistant-rendered-parts", AssistantRenderedPartsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/body/useAssistantRenderedParts.tsx": {
      "module": "src/ui/use-assistant-rendered-parts.tsx",
      "exports": {
        "useAssistantRenderedParts": "useAssistantRenderedParts"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Rendered assistant parts | `chat/message/body/useAssistantRenderedParts.tsx` | `src/ui/use-assistant-rendered-parts.tsx`: sliced answer text, reasoning, tool rows, notices and inline actions | The transcript supplies its current slice, selection state, native export anchors and resolved notice/report readers. |
```

## Lifted props

| Prop | React source |
|---|---|
| `slice` | `MessageSliceContext`; absent means the uncut message. |
| `sessionNoticeOf`, `sessionReportOf` | `readSessionNoticePart` and `readSessionReportPart` results plus the native presentation and navigation inputs of their child units. Without readers, parts follow the normal tool checks. |
| `answerSelected`, `onToggleAnswer` | The selection state and toggle supplied by the message selection store; absent means no active selection. |
| `messageTextContentRef` | React's export DOM ref and `data-message-select-unit` are replaced by registration of the native `ViewRef`, part ID and answer-selection key. The owner removes the anchor on the matching null callback. |
| `staticToolDetails`, `currentDirectory` | Resolved readers and actions required by the native `StaticToolRow`. |

## Keyboard and accessibility

The renderer adds no tab stops. Selection is exposed on the first unsliced answer text only; a later or clipped segment carries its selection state without a second checkbox. Inline actions, the fold and tool headers, and nested cards keep their child controls and keyboard behavior. The fixtures exercise Enter on the tool, Space on selection and the inline action, and the reasoning display preference.

## Needs from other units

`message-selection-mark` accepts `selected`, `onToggle` and `testID` on its real checkbox. `parts-assistant-text-part`, `reasoning-part`, `session-notice-block`, `progressive-group`, `shown-tool-card`, `tool-part` and `fade-in-on-reveal` own their individual presentation. `tool-part` forwards its prefix to the actual `ToolPartContent` header. `timer` is supplied by the session-notice-block icon registration.
