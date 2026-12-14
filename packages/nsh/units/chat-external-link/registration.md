# chat-external-link registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ChatExternalLinkFixture } from "./fixtures/chat-external-link";
```

```tsx
  ["chat-external-link", ChatExternalLinkFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChatExternalLinkFixture } from "./chat-external-link";
```

```ts
  ["chat-external-link", ChatExternalLinkFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/ChatExternalLink.tsx": {
      "module": "src/ui/chat-external-link.tsx",
      "exports": {
        "ChatExternalLink": "ChatExternalLink"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| ChatExternalLink (`components/chat/message/parts/ChatExternalLink.tsx`) | `src/ui/chat-external-link.tsx` | The anchor is a pressable view with the `link` role while it has a safe href (an `<a>` without `href` has no link role). A plain primary press calls the chat's opener with the href as written, as React's click handler does; a press with a modifier or a middle click opens the safe href outside the app with `openUrl`, standing for the browser's new-tab navigation (`target="_blank"`). React's other anchor attributes port as `class`, `title` (a tooltip) and `aria-label`; `onPointerDown` and the rest of `React.ComponentProps<'a'>` are not ported (NSH gives a nested press to the innermost pressable only, so callers need no stop). The browser's link context menu is not ported. |
```

## Lifted props

- `chatExternalLinkHref?: string` — the result of `chatExternalLinkHref(href)` (`components/chat/message/parts/chatExternalLinkHref.ts`, on `lib/url.ts`'s `getUrlScheme`, not admitted): the href, or `undefined` for a `javascript:` link. Absent: `undefined`, so the view has no link role and a modified press opens nothing.
- `openChatLink?: (url: string) => void` — `useOpenChatLink(useEffectiveDirectory() ?? "")` (`components/chat/useOpenChatLink.ts`, `hooks/useEffectiveDirectory.ts`, not admitted). Absent: `openUrl(href)`, the hook's final fallback (`openExternalUrl`).

## Needs from other units

- Callers (tool result rows, web search results, JSON summary, guest tool cards): pass both lifted props once `lib/url.ts` and `useOpenChatLink` are admitted.
