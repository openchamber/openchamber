# Chat view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ChatViewFixture } from "./fixtures/chat-view";
  ["chat-view", ChatViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChatViewFixture } from "./chat-view";
  ["chat-view", ChatViewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/ChatView.tsx": {
      "module": "src/ui/chat-view.tsx",
      "exports": {
        "ChatView": "ChatView"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Chat view | `components/views/ChatView.tsx` | `src/ui/chat-view.tsx`: the selected or pinned session identifies the error boundary; the chat column receives the view's props | The column and error screen belong to `chat-container` and `chat-error-boundary`. `ChatView` draws no controls of its own and has no React tests of its own. |
```

## Lifted props

None. `sync/session-ui-store.ts` is admitted. The boundary follows its `currentSessionId` in the main view and uses the pinned ID in a pinned view.

## Needs from other units

- `chat-container`: the `ChatContainer` export accepts `active`, `readOnly`, `pinnedSession`, and `registerParentSessionBack`. The fixture mounts the real column with an inactive, selected read-only session and unresolved pins.
- `chat-error-boundary`: the `ChatErrorBoundary` export accepts children and a reactive `sessionId`. It catches a render failure in the child, shows the session ID, and clears the fallback when that ID changes.
