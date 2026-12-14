# session-mention-chips: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SessionMentionChipsFixture } from "./fixtures/session-mention-chips";
```

```tsx
  ["session-mention-chips", SessionMentionChipsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionMentionChipsFixture } from "./session-mention-chips";
```

```ts
  ["session-mention-chips", SessionMentionChipsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/sessionMentionChips.tsx": {
      "module": "src/ui/session-mention-chips.tsx",
      "exports": {
        "sessionMentionChipsOf": "sessionMentionChipsOf",
        "SessionMentionChipsContext": "SessionMentionChipsContext",
        "withSessionMentionChips": "withSessionMentionChips"
      },
      "hand": true
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| session-mention-chips | `components/chat/message/parts/sessionMentionChips.tsx` | `src/ui/session-mention-chips.tsx` | Written by hand (helpers and a context, no component). `SessionMentionChipsContext` is an NSH `context`. Reading context parts, finding session links in text and keying a link are modules NSH does not admit, so they are passed in (below); without them there are no chips and text stays whole. A chip's `key` is its `testID` (`<keyPrefix>-<start>`). |
```

## Lifted props

| Argument | On | Stands for (packages/ui module) | Absent |
|---|---|---|---|
| `sources.isVSCodeRuntime` | `sessionMentionChipsOf` | `isVSCodeRuntime()` (`lib/desktop.ts`) | `false` |
| `sources.readContextPart` | `sessionMentionChipsOf` | `readContextPart` (`lib/messages/contextParts.ts`) | no chips |
| `sources.sessionLinkKey`, `links.sessionLinkKey` | both | `sessionLinkKey` (`lib/sessionLinks.ts`) | no chips / text whole |
| `links.findSessionLinks` | `withSessionMentionChips` | `findSessionLinks(text, appOwnOrigins())` (`lib/sessionLinks.ts`, `lib/router/appOrigins.ts`) | text whole |
| `links.onOpenSessionLink` | `withSessionMentionChips` | `openSessionLink(sessionId, messageId)` (`lib/router/openSessionFromRoute.ts`) | host navigation must be supplied at integration |

## Behavior coverage

- The real React fixture uses `sessionMentionChipsOf` on serialized context parts and `withSessionMentionChips` to render them. The native fixture gives its hook the corresponding lifted context payloads and link ranges. Empty, VS Code, narrow, and RTL with a localized session title are common states.
- `UserTextPart.test.ts` passes the mention map into markdown preparation in three cases. This unit asserts the exact metadata-to-chip entries for the session and message, a nonmatching target left as text, and intact surrounding text. Markdown-specific escaping, protected markdown ranges, and the punctuation joiner belong to `prepareUserMarkdownContent` at the caller.
- Every emitted chip is an enabled button named by its visible label. Tab focuses chips in text order, Enter and Space activate the focused chip, and a pointer press opens the same destination. Assert the session and message IDs, not merely a press count.

## Needs from other units

- `session-mention-chip-button`: used with React's props (`chip`, `target`) plus `testID` and the lifted `onOpenSessionLink(sessionId, messageId)` callback. It owns button accessibility, focus-visible visuals and activation.
- `attachment-citation-chips` (not written yet): its `InlineTextNode` type, `string | JSX.Element` in NSH.
