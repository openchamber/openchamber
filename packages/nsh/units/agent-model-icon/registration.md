## `packages/nsh/harness/Harness.tsx`

```tsx
import { AgentModelIconFixture } from "./fixtures/agent-model-icon";
  ["agent-model-icon", AgentModelIconFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { AgentModelIconFixture } from "./agent-model-icon";
  ["agent-model-icon", AgentModelIconFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/body/AgentModelIcon.tsx": {
      "module": "src/ui/agent-model-icon.tsx",
      "exports": {
        "AgentModelIcon": "AgentModelIcon"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Agent model icon | `chat/message/body/AgentModelIcon.tsx` | `src/ui/agent-model-icon.tsx` | Callers supply the resolved agent color from `useAgentColors`, which is outside the NSH shared module list. Without it, the icon uses the default Build color. |
```

## Lifted props

- `agentColor?: string` is the paint color from `@/hooks/useAgentColors`'s `getAgentColor(agentName).color`. Resolve theme tokens to their current color before passing it. Supply the resolved color for named agents, including names absent from the roster, so React's roster and name-based colors carry through. Omission uses `status-success`, the resolver's anonymous and unconfigured Build default.

## React tests and interactions

The icon has no adjacent component tests or controls. The message footer's provider test covers switching to this glyph after a provider logo fails; that switch belongs to the footer and provider logo. This unit always draws the same decorative 13-point glyph, including in a frame narrower than the glyph. The long Arabic name exercises the RTL fixture and does not render as icon text.
