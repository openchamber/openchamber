# parts-user-context-part registration

The codemod said "cannot" (the module's component is a default export behind `React.memo`); the unit is written by hand in the codemod's layout and default-exports `UserContextPart`, as React does.

## packages/nsh/harness/Harness.tsx

```tsx
import { PartsUserContextPartFixture } from "./fixtures/parts-user-context-part";
```

```tsx
  ["parts-user-context-part", PartsUserContextPartFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PartsUserContextPartFixture } from "./parts-user-context-part";
```

```ts
  ["parts-user-context-part", PartsUserContextPartFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/UserContextPart.tsx": {
      "module": "src/ui/parts-user-context-part.tsx",
      "exports": {
        "default": "default"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "chat-1",
```

```json
  "terminal",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_chat_1 from "./chat-1.svg";
```

```ts
import icon_terminal from "./terminal.svg";
```

```ts
  "chat-1": icon_chat_1,
```

```ts
  "terminal": icon_terminal,
```

The SVG files (written by `node tools/icons.mjs`) are committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| UserContextPart | `packages/ui/src/components/chat/message/parts/UserContextPart.tsx` | `src/ui/parts-user-context-part.tsx` | `title` tooltips are NSH tooltips; the `sr-only` summary of a captionless or collapsed card is the pressable's `accessibilityLabel`. `whitespace-pre-wrap break-words` is NSH text's own wrapping. `dir="auto"` on a quote body is the paragraph's own direction; an explicit `ltr`/`rtl` from the excerpt is `writingDirection`. The keydown handlers (Enter and Space on the card and the quote, `stopPropagation` on the open-source button) are NSH presses: a focused pressable takes Enter and Space, and the inner button takes its own press. A chat quote without a stored anchor reveals only when `legacyChatQuoteAnchor` is given. `React.memo` has no counterpart: the component is reactive per prop. The module has no React tests of its own. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `openCommentSource` | `useOpenCommentSource(useEffectiveDirectory())` and `opensDiff` (`components/comments/useOpenCommentSource.ts`, `hooks/useEffectiveDirectory.ts`, not admitted) | no open-source button, as React without a directory |
| `changeRequestTerm` | `useChangeRequestTerm(provider)` (`lib/source-control/providers/registry.ts`, not admitted) | `"pullRequest"` |
| `fileWithDiffCommentOrigin` | `fileWithDiffCommentOrigin` (`lib/diffCommentOrigin.ts`, not admitted) | the file name without the origin label |
| `quoteHighlights` | `useChatQuoteHighlightApi()` (`components/chat/hooks/chatQuoteHighlightStore.ts`), passed by the transcript's prompt row | `null`: a chat quote expands instead of revealing its source |
| `legacyChatQuoteAnchor` | `legacyChatQuoteAnchor` (`lib/chatQuoteAnchor.ts`), passed by the transcript's prompt row | a quote without a stored anchor does not reveal |

## Fixture

Every state is its own payload: a code comment over a range, on one line, on the whole file and collapsed, a terminal selection, a browser note, a review comment, a failed check, a file quote, a long chat quote (clamped to four lines), a narrow frame and a Hebrew quote right to left. The shared page card (`received-page-card`) is not in a state: it reads the received pages stores. The NSH fixture gives the open-source action and the quote highlights only under `host.params.opener` and `host.params.highlights`, for the behavior test; the layout states match React, which has neither without a directory and a highlight provider.

## Needs from other units

- `attachment-citation-chips`: `withAttachmentChips(text, filenames, keyPrefix)` returning NSH nodes for a `Text`.
- `received-page-card`: `ReceivedPageCard` with React's `payload`.

## Fix pass

States added on both sides: a collapsed chat quote (captionless: its first line with the summary as the button's name), a file quote over a line range, a browser note whose typed comment wins over the page's, and a session reference, which draws nothing. Keyboard: the quote with a body is focusable and Space or Enter toggles it (`interactions.json` plays focus and Enter; the test plays Tab and Space).
