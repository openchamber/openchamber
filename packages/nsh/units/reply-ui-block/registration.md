## packages/nsh/harness/Harness.tsx

```tsx
import { ReplyUiBlockFixture } from "./fixtures/reply-ui-block";

  ["reply-ui-block", ReplyUiBlockFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReplyUiBlockFixture } from "./reply-ui-block";

  ["reply-ui-block", ReplyUiBlockFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/uiBlocks/ReplyUiBlock.tsx": {
      "module": "src/ui/reply-ui-block.tsx",
      "exports": {
        "ReplyUiBlock": "ReplyUiBlock"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Reply UI block | `components/chat/uiBlocks/ReplyUiBlock.tsx` | `src/ui/reply-ui-block.tsx`: reply host and session-scoped drafts for `UiBlock` | Answer lookup and delivery are supplied by the session owner until `replyAnswer.ts` is admitted. Drafts use NSH's in-memory session storage and last for the native app session. |
```

## Lifted props

- `answered` is the recorded answer from `useUiBlockReplyAnswer` in `components/chat/uiBlocks/replyAnswer.ts`. The caller supplies the answer for the current runtime, directory, session, message and block. The default is `null`.
- `sendUiBlockReplyAnswer` is the delivery operation from `components/chat/uiBlocks/replyAnswer.ts`. The caller owns staged-revert handling and stable synthetic input IDs across retries. With no operation supplied, the reply remains readable and its answer controls are disabled.

## Needs from other units

- `src/ui/ui-block.tsx` must export `UiBlock` and `UiBlockHost` and accept the React reply host and draft storage contracts. It owns all rendered controls, focus behavior, loading and error feedback, and draft reads and writes.
- `ReplyUiBlock.tsx` has no colocated React tests. The wrapper tests exercise the hosted answer path, including the decision retry behavior from `UiBlock.test.tsx`. Porting the rest of that module's tests belongs to `ui-block`.
- The React reference separates independent text hosts in the answered, restored and error frames so the dump compares each text separately. The interactions reach controls by Tab order because the wrapper does not own control IDs.
