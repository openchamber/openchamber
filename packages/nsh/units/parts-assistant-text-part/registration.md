# parts-assistant-text-part registration

The codemod said "cannot" (the module's export is `React.memo` of the component), so it registered nothing; these lines are written by hand in the layout of the others.

## packages/nsh/harness/Harness.tsx

```tsx
import { AssistantTextPartFixture } from "./fixtures/parts-assistant-text-part";
```

```tsx
  ["parts-assistant-text-part", AssistantTextPartFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AssistantTextPartFixture } from "./parts-assistant-text-part";
```

```ts
  ["parts-assistant-text-part", AssistantTextPartFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/AssistantTextPart.tsx": {
      "module": "src/ui/parts-assistant-text-part.tsx",
      "exports": {
        "default": "default"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| AssistantTextPart | `components/chat/message/parts/AssistantTextPart.tsx` | `src/ui/parts-assistant-text-part.tsx` (default export): a text or reasoning part drawn through `MarkdownRenderer`, a finished generated commit or PR result as its card, nothing for invisible text or other part types; a `range` slices the text and drops the margin on the side where the answer continues | The streaming text throttle and stream commit (`useStreamingTextThrottle`, `resolveAssistantDisplayText` in the hot `assistantTextVisibility.ts`) are NSH's Rust stream commit (`stream_commit.rs`, `PartText`): the host passes the committed text as `displayText` while streaming. The streaming rule (not finalized and the phase streaming or cooldown) is written in the unit because the hot module may not be imported. `streamPerfCount` / `streamPerfObserve` (dev instrumentation) and the `data-answer-*`, `data-reasoning-*` and `data-streaming-reply` attributes (DOM hooks for selection, copy and scroll) are not ported. `React.memo` has no counterpart (NSH components run once). Text parts read `text` only: `content` and `value` exist on no text or reasoning part type |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `displayText?: string` (default: the part's text; the fixture passes what `commitStreamedText` commits, as React shows it) | `resolveAssistantDisplayText({ textContent, throttledTextContent: useStreamingTextThrottle(...), isStreaming })` while streaming |
| `guestLinks?: readonly GuestLinkRule[] \| null` (default `[]` for text parts) | `useGuestLinkRules()` (`lib/guests/links`, a hook over the guests store) |

## Needs from other units

- `markdown-renderer` (not written yet): `MarkdownRenderer` with React's props (`content`, `part`, `messageId`, `isAnimated`, `isStreaming`, `variant`, `enableFileReferences`, `onShowPopup`, `guestLinks`).
- `generated-json-result-card` (not written yet): `GeneratedJsonResultCard` with `result`.
