# settings-target-picker registration

### packages/nsh/harness/Harness.tsx

```ts
import { SettingsTargetSelectionProviderFixture } from "./fixtures/settings-target-picker";
  ["settings-target-picker", SettingsTargetSelectionProviderFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SettingsTargetSelectionProviderFixture } from "./settings-target-picker";
  ["settings-target-picker", SettingsTargetSelectionProviderFixture],
```

### packages/nsh/src/ui/icons/names.json

```json
  "computer",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_computer from "./computer.svg";
  "computer": icon_computer,
```

### packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsTargetPicker.tsx": {
      "module": "src/ui/settings-target-picker.tsx",
      "exports": {
        "SettingsTargetSelectionProvider": "SettingsTargetSelectionProvider",
        "SettingsMachinePicker": "SettingsMachinePicker",
        "SettingsMachineMark": "SettingsMachineMark",
        "SettingsNavGroup": "SettingsNavGroup"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| settings-target-picker | `components/sections/shared/SettingsTargetPicker.tsx` | `src/ui/settings-target-picker.tsx` | The machine target stores (`lib/settings/machine-target`, `lib/locations/nodes-store`, `hooks/useMachines`, `lib/desktop`) and the snippet replacement confirmation are not admitted: their values are props, and the provider's `select` does what React's provider does (capture, confirm, select). `useLoadMachineMarks` is the owner's job. The trigger's mobile hit area (`oc-row-icon-button::after`), `outline-hidden` and `dir="auto"` have no NSH counterpart; the menu's `max-w-[min(20rem,calc(100vw-2rem))]` is `max-w-80`. React has no tests of this module. |
```

## Lifted props

- `SettingsTargetSelectionProvider.select`: the selection React's provider builds from `captureSettingsTarget`, `settingsTarget`, `selectSettingsTarget` (`lib/settings/machine-target`) and `confirmReplacement` (`components/sections/snippets/useConfirmSnippetReplacement`).
- `SettingsTargetSelectionProvider.dialog`: the confirmation dialog `useConfirmSnippetReplacement` returns.
- `SettingsMachinePicker.machine`, `.pending`: `useSettingsTarget(area)` (`lib/settings/machine-target`).
- `SettingsMachinePicker.hasMachines`: `useHasPairedMachines()` (`hooks/useMachines`).
- `SettingsMachinePicker.nodes`: `useMachines()` (`hooks/useMachines`), already sorted by name.
- `SettingsMachineMark.node`: `useNodesStore((state) => state.nodes.get(machine))` (`lib/locations/nodes-store`).
- `SettingsNavGroup.area`: `isVSCodeRuntime() ? null : settingsTargetArea(group)` (`lib/desktop`, `lib/settings/machine-target`).
- `SettingsNavGroup.machine`, `.pending`, `.hasMachines`, `.nodes`: as on the picker, passed to it.

## Needs from other units

- dropdown-menu: `DropdownMenuRadioItem` takes only a `label` string. React's machine option draws a status dot (`bg-[var(--status-success)]` or `bg-muted-foreground`), the name, and an "offline" tag (`settings.view.nav.machineOffline`) inside the item; the port draws only the name until the item takes children.
