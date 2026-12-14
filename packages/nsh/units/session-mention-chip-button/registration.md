# session-mention-chip-button registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionMentionChipButtonFixture } from "./fixtures/session-mention-chip-button";
```

```tsx
  ["session-mention-chip-button", SessionMentionChipButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionMentionChipButtonFixture } from "./session-mention-chip-button";
```

```ts
  ["session-mention-chip-button", SessionMentionChipButtonFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/SessionMentionChipButton.tsx": {
      "module": "src/ui/session-mention-chip-button.tsx",
      "exports": {
        "SessionMentionChipButton": "SessionMentionChipButton"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "double-quotes-l",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_double_quotes_l from "./double-quotes-l.svg";
```

```ts
  "double-quotes-l": icon_double_quotes_l,
```

`src/ui/icons/double-quotes-l.svg` (from `node tools/icons.mjs`) is committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| SessionMentionChipButton (`components/chat/message/parts/SessionMentionChipButton.tsx`) | `src/ui/session-mention-chip-button.tsx` | `INTERACTIVE_REFERENCE_CHIP_CLASS`'s `em` sizes are computed for the chat's 14 px text (12.25 px chip text, 16 px tall, 13.5 px icon); the chip is a pressable view, not an inline `<button>` on the text's baseline (`align-middle`, `-my-[0.2em]`). The `title` is a tooltip. NSH gives the press to the innermost pressable, so the row around it does not hear it, as React's `stopPropagation`. |
```

## Lifted props

- `openSessionLink?: (sessionId: string, messageId: string | null) => void` — `openSessionLink` of `lib/router/openSessionFromRoute.ts` (not admitted; the wave's collector wires the real navigation to the message). Absent: the press does nothing.

## Needs from other units

- The collector of the chat column: pass `openSessionLink` with navigation to `messageId`.
