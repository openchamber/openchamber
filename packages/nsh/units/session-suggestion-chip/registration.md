# Session suggestion chip registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionSuggestionChipFixture } from "./fixtures/session-suggestion-chip";
  ["session-suggestion-chip", SessionSuggestionChipFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionSuggestionChipFixture } from "./session-suggestion-chip";
  ["session-suggestion-chip", SessionSuggestionChipFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/SessionSuggestionChip.tsx": {
      "module": "src/ui/session-suggestion-chip.tsx",
      "exports": {
        "SessionSuggestionChip": "SessionSuggestionChip"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "pencil-ai-2",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_pencil_ai_2 from "./pencil-ai-2.svg";
  "pencil-ai-2": icon_pencil_ai_2,
```

## packages/nsh/DOCUMENTATION.md

```md
| Session suggestion chip | `components/chat/SessionSuggestionChip.tsx` | `src/ui/session-suggestion-chip.tsx` | The host supplies the resolved suggestion and persists dismissal. Native press focus follows the platform; NSH has no cancellable mouse-down or DOM click propagation. |
```

## Lifted props

- `suggestion?: string | null` supplies the resolved `suggestion` from `@/hooks/useSessionAssist`. The host provides it after applying the session settings, status and metadata rules. An absent value renders no chip.
- `onDismissSuggestion?: (sessionId: string) => void | Promise<void>` replaces the write through `@/sync/session-actions`. The host removes only `openchamber.assist.suggestion` from the named session and publishes the updated suggestion. An absent callback leaves the chip untouched. A failed write leaves the suggestion available for retry.

## Needs from other units

- `src/ui/button.tsx` does not expose a tooltip bound to the focusable press target. The chip uses a native button-role view with the landed `TooltipContent` to keep the tooltip on that target.

## Fixture coverage

The React fixture seeds the real directory store and answers the metadata request with fixture data. The open and closed tooltip states are reached through `interactions.json`. The French narrow-frame suggestion and Arabic RTL suggestion are session content.

There are no React tests beside `SessionSuggestionChip.tsx`.
