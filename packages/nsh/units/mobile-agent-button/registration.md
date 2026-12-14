## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileAgentButtonAutoFixture, MobileAgentButtonEmptyFixture, MobileAgentButtonFixture } from "./fixtures/mobile-agent-button";
  ["mobile-agent-button", MobileAgentButtonFixture],
  ["mobile-agent-button-auto", MobileAgentButtonAutoFixture],
  ["mobile-agent-button-empty", MobileAgentButtonEmptyFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MobileAgentButtonAutoFixture, MobileAgentButtonEmptyFixture, MobileAgentButtonFixture } from "./mobile-agent-button";
  ["mobile-agent-button", MobileAgentButtonFixture],
  ["mobile-agent-button-auto", MobileAgentButtonAutoFixture],
  ["mobile-agent-button-empty", MobileAgentButtonEmptyFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/MobileAgentButton.tsx": {
      "module": "src/ui/mobile-agent-button.tsx",
      "exports": {
        "MobileAgentButton": "MobileAgentButton"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| MobileAgentButton | `components/chat/MobileAgentButton.tsx` | `src/ui/mobile-agent-button.tsx`: tap cycles the agent, a 500 ms hold opens the picker, and Auto hides the control | NSH handles the press gesture and shows the hint with its native desktop tooltip. The caller supplies session selection, availability and the resolved resting color |
```

## `packages/nsh/theme/derived.json`

```json
    "mobile-agent-button-resting": "color-mix(in oklab, var(--status-success) 55%, var(--muted-foreground))",
```

Regenerate the theme files after applying the derived token so the comparison uses the Build label's resting color in both appearances. `error-warning` already ships in the icon registry.

## Lifted props

| Prop | React source | When omitted |
|---|---|---|
| `currentSessionId` | `components/chat/chatColumnSession.ts`, `useChatSessionSelection` | Uses the shared session UI store's current session. A pinned column passes its own ID or `null`. |
| `sessionAgentName` | `sync/selection-store.ts`, `getSessionAgentSelection` | Uses the current agent from the shared configuration store. |
| `agentUnavailable` | `components/chat/agentAvailability.ts`, `useAgentMissingFromCatalog` | Shows no warning. The caller supplies the result for the current agent in the chat's directory once the catalog is known. |
| `restingAgentColor` | `hooks/useAgentColors.ts`, `useAgentColors`, and `lib/agentColors.ts`, `restingAgentColor` | Uses the built-in Build resting tone. The caller supplies the resolved resting color for custom or palette-assigned colors. |

## Fixture coverage

The Auto and empty frames use separate fixture entries because the React model and roster are global store values. The empty English label matches React's `Select agent` fallback. The main fixture uses Arabic for the unavailable-agent hint and includes both layout directions. Both fixtures include a custom color, a new draft ignoring a saved session selection, and a configured agent becoming the default again after a tap.

The cross-runtime steps cover the short press, hover fill, and the focus and keyboard path. The headless behavior test covers the 500 ms hold and pointer cancellation because the shared step format has no hold gesture. The button invokes the picker's owner callback; the picker is outside this unit.

NSH owns pointer focus and touch gesture arbitration. It has no equivalent of `mousedown.preventDefault()` that preserves Tab focus, or of CSS `touch-none`. The native recognizer takes primary presses. The context-menu handler consumes the secondary gesture without opening a menu.
