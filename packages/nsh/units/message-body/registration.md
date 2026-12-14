# message-body registration

## packages/nsh/harness/Harness.tsx

```
import { MessageBodyFixture } from "./fixtures/message-body";
  ["message-body", MessageBodyFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { MessageBodyFixture } from "./message-body";
  ["message-body", MessageBodyFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/MessageBody.tsx": {
      "module": "src/ui/message-body.tsx",
      "exports": {
        "default": "MessageBody"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| MessageBody | `components/chat/message/MessageBody.tsx` | `src/ui/message-body.tsx` | Selects the user or assistant body and forwards that branch's input. Native extra-action icons are JSX elements. |
```

## Lifted props

- `userBody` and `assistantBody` carry the native child ports' additional host inputs. The wrapper uses the same user/assistant decision and user fields when these inputs are absent.

## Needs from other units

- `body-user-message-body` owns truncation, quote counts, action visibility, and the timeline expansion notification. The expansion interaction uses the child's expansion and collapse IDs; coordinate those IDs at integration.
- `assistant-message-body` owns reasoning lifetime and the provider-to-agent icon fallback. The separate start/end reasoning and provider fallback fixtures exercise the relevant branches; the test verifies that the model value survives both provider-icon states.
- `ChatMessage` owns steer grace timing, queued send delivery, and the waiting announcement from `MessageBody.pendingUser.test.tsx`. This unit forwards pending state, checks that Copy is available, and checks that the caller's Revert action appears after delivery.
- The default layout compares the user bubble. Both fixtures accept a `state` parameter for the additional cases.

