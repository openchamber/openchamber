## `packages/nsh/harness/Harness.tsx`

```tsx
import { PromptOriginLinkFixture } from "./fixtures/prompt-origin-link";
  ["prompt-origin-link", PromptOriginLinkFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { PromptOriginLinkFixture } from "./prompt-origin-link";
  ["prompt-origin-link", PromptOriginLinkFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/body/PromptOriginLink.tsx": {
      "module": "src/ui/prompt-origin-link.tsx",
      "exports": {
        "PromptOriginLink": "PromptOriginLink"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Prompt origin link | `components/chat/message/body/PromptOriginLink.tsx` | `src/ui/prompt-origin-link.tsx`: saved or live title, localized attribution, and a button that opens the source session | The caller supplies the live title and route action because React's sync context and router are not shared. The browser's `title` hint uses NSH's native hover hint. |
```

## Lifted props

- `liveTitle?: string` is the result of `useSessionSelector` from `@/sync/sync-context`. The caller supplies the trimmed title or `undefined` if it is missing or blank. The link falls back to the title recorded on the prompt, then the translated unknown-session label.
- `openSessionLink?: (sessionId: string, messageId: string | null) => void | Promise<void>` is the route action from `@/lib/router/openSessionFromRoute`. Activation passes the origin session ID and `null` for the message ID. Without a caller-supplied route action, the button still renders and activation has no navigation destination.
