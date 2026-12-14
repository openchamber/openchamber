# Registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { AgentSelectorEmptyFixture, AgentSelectorErrorFixture, AgentSelectorFallbackFixture, AgentSelectorFixture, AgentSelectorLoadingFixture, AgentSelectorSubagentsOnlyFixture } from "./fixtures/multirun-agent-selector";

  ["multirun-agent-selector", AgentSelectorFixture],
  ["multirun-agent-selector-empty", AgentSelectorEmptyFixture],
  ["multirun-agent-selector-error", AgentSelectorErrorFixture],
  ["multirun-agent-selector-fallback", AgentSelectorFallbackFixture],
  ["multirun-agent-selector-loading", AgentSelectorLoadingFixture],
  ["multirun-agent-selector-subagents-only", AgentSelectorSubagentsOnlyFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { AgentSelectorEmptyFixture, AgentSelectorErrorFixture, AgentSelectorFallbackFixture, AgentSelectorFixture, AgentSelectorLoadingFixture, AgentSelectorSubagentsOnlyFixture } from "./multirun-agent-selector";

  ["multirun-agent-selector", AgentSelectorFixture],
  ["multirun-agent-selector-empty", AgentSelectorEmptyFixture],
  ["multirun-agent-selector-error", AgentSelectorErrorFixture],
  ["multirun-agent-selector-fallback", AgentSelectorFallbackFixture],
  ["multirun-agent-selector-loading", AgentSelectorLoadingFixture],
  ["multirun-agent-selector-subagents-only", AgentSelectorSubagentsOnlyFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/multirun/AgentSelector.tsx": {
      "module": "src/ui/multirun-agent-selector.tsx",
      "exports": {
        "AgentSelector": "AgentSelector"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Multi-run agent selector | `packages/ui/src/components/multirun/AgentSelector.tsx` | `src/ui/multirun-agent-selector.tsx` | The native Select uses a native overlay for either value of `portalToBody`. The shared Select has no Ctrl+N/P navigation seam. |
```

## Lifted props

None. `@/stores/useConfigStore`, `@/lib/agentLabel`, and `@/components/chat/mobileControlsUtils` are admitted shared modules.

## Needs from other units

The landed `Select` takes an `options` array and render callbacks. These cover the original trigger value, unlabeled group, and translated option rows. There is no need for `SelectContent`, `SelectGroup`, `SelectItem`, `SelectTrigger`, or `SelectValue` exports.

The native `Select` has no public action for moving its highlight on Ctrl+N/P. It owns arrow navigation, typeahead, and dismissal. The native popup also has a minimum width equal to the trigger width; React's `fitContent` allows a popup narrower than its trigger.

## Fixtures

The catalog fixtures run separately because React's configuration store is global. Loading, an empty result, and a failed result all show the same placeholder in React. `interactions.json` opens the live picker on both sides and captures the popup, highlighted option, and committed choice. The React fixture tags the popup's actual rows and moves the portal into the capture root without resetting its focus.

A catalog with visible subagents but no primary agents shows the placeholder without requesting a reload. A padded valid selection is accepted by the default-selection effect without being rewritten. The combobox opens on pointer press, Enter or Arrow Down; Escape returns focus to the trigger without changing its value. Disabled triggers never open or replace their value.
