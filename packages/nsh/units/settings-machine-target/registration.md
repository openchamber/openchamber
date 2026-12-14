# settings-machine-target registration

## packages/nsh/harness/Harness.tsx

```
import { SettingsMachineTargetFixture } from "./fixtures/settings-machine-target";
  ["settings-machine-target", SettingsMachineTargetFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { SettingsMachineTargetFixture } from "./settings-machine-target";
  ["settings-machine-target", SettingsMachineTargetFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsMachineTarget.tsx": {
      "module": "src/ui/settings-machine-target.tsx",
      "exports": {
        "SettingsMachineTarget": "SettingsMachineTarget"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SettingsMachineTarget | `components/sections/shared/SettingsMachineTarget.tsx` | `src/ui/settings-machine-target.tsx` | Gates the selected Settings area on checkout availability and machine support. The native area, directory, and credential lock contexts expose accessors to descendants. |
```

## Lifted props

- `target` is the resolved result of `useSettingsTarget(area, scope)`; `node` is the chosen node's reachability and checkout status. An absent target is the local global Settings view.
- `support`, `retrySupport` and `runtimeKey` carry `useMachineSettingsSupport` and the runtime identity. Only a result for the selected machine and runtime can enable remote settings.
- `retryMachine` and `refreshRecentGlobalSessions` run the existing host retry and session refresh. `onSelectTarget` and `projectSelector` pass the parent target selection contract to the unavailable page.

## Needs from other units

- The project selector, provider settings and other descendants consume `SettingsTargetAreaContext`, `SettingsDirectoryContext`, and `MachineCredentialLock` after the matching settings modules land.
- `settings-machine-unavailable` owns the status messages, update action, checkout picker and local fallback button.
- The default layout reference covers the local child. The shared `state` fixture parameter selects each remaining case for separate captures.

