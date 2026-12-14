# Commands agent selector

## Lifted props

- `agentsStoreAgents` and `loadAgentsStore` carry the fallback roster and loader from `@/stores/useAgentsStore`. They default to an empty list and no fallback request. The admitted config store still owns scoped catalogs, readiness confirmation, and config loads.
- `visibleAgents` accepts the caller's visibility projection from `@/stores/useAgentsStore`. The default uses the admitted store's active getter where applicable and honors the roster's standard and legacy hidden flags in scoped and fallback data.
- `deviceIsMobile` carries `useDeviceInfo().isMobile` from `@/lib/device`. It defaults to the native device classification; the UI store's mobile flag still takes precedence.
- `worktreeSetupFailed` carries the per-directory bootstrap failure used by `@/hooks/useOpenCodeReadiness`. It defaults to false. Scoped catalog confirmation and `init_error` come from the admitted config store.
- `getAgentColor` carries the full and resting colors from `@/hooks/useAgentColors` and `@/lib/agentColors`. The Build fallback uses the theme's success color and the same resting mix. Other names use muted foreground when the host does not supply the palette.

## Needs from other units

None. The desktop menu uses the landed combined `DropdownMenu` with its `trigger` and `contentClass` props. The mobile sheet and its rows use the landed ports.

## Fixture

The reference uses the real config and UI stores. The fixture's device button switches the entire roster matrix because the React mobile flag belongs to the shared UI store. Use a state ID as the React page hash or the NSH harness `state` parameter to isolate it. The base ID keeps the desktop matrix and its device switch. The fixture opens the real React trigger in the two initially open states; `interactions.json` exercises ordinary opening and dismissal on both runtimes.

## `packages/nsh/harness/Harness.tsx`

```tsx
import { CommandsAgentSelectorFixture } from "./fixtures/commands-agent-selector";
  ["commands-agent-selector", CommandsAgentSelectorFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { CommandsAgentSelectorFixture } from "./commands-agent-selector";
  ["commands-agent-selector", CommandsAgentSelectorFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/commands/AgentSelector.tsx": {
      "module": "src/ui/commands-agent-selector.tsx",
      "exports": {
        "AgentSelector": "AgentSelector"
      }
    },
```

## `packages/nsh/theme/derived.json`

```json
    "commands-agent-selector-build-resting": "color-mix(in oklab, var(--status-success) 55%, var(--muted-foreground))",
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Commands agent selector | `sections/commands/AgentSelector.tsx` | `src/ui/commands-agent-selector.tsx` | `dropdownPortalToBody` is retained for callers; all menus use the native overlay. The host supplies legacy fallback agents and colors when needed. |
```
