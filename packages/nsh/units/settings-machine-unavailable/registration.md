# Settings machine unavailable registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SettingsMachineUnavailableFixture } from "./fixtures/settings-machine-unavailable";
  ["settings-machine-unavailable", SettingsMachineUnavailableFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SettingsMachineUnavailableFixture } from "./settings-machine-unavailable";
  ["settings-machine-unavailable", SettingsMachineUnavailableFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsMachineUnavailable.tsx": {
      "module": "src/ui/settings-machine-unavailable.tsx",
      "exports": {
        "SettingsMachineUnavailable": "SettingsMachineUnavailable"
      }
    },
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

### packages/nsh/DOCUMENTATION.md

```md
| settings-machine-unavailable | `components/sections/shared/SettingsMachineUnavailable.tsx` | `src/ui/settings-machine-unavailable.tsx` | Draws the failure reasons and Usage-specific copy, with retry, local target selection, checkout choice and the shared machine-update action. The host supplies target selection. NSH uses a polite live region for status; the shared ContentState still needs a way to place it on the title alone and match the title weight. |
```

## Lifted props

`onSelectTarget` is the `SettingsTargetSelection` result from `lib/settings/machine-target`. Without it, Use this computer has no effect. `projectSelector` provides the checkout data from `SettingsProjectSelector`; without it there is no selectable checkout.

## Controls

- Retry and Use this computer are enabled buttons with localized names. Tab follows their visual order, and Enter, Space or a pointer press activates the focused button. Local targets omit Use this computer.
- The checkout picker precedes Retry. Space opens it, Escape dismisses it and returns focus to the trigger, and choosing a project forwards its directory with the area and machine ID. The picker is absent if there are no checkouts.

## Needs from other units

`machine-update-action` owns update eligibility, availability, progress, and the disabled button while the update runs. The paired fixtures use no linked update candidate, so the available and running update branches still need paired coverage once that unit can supply its data. `content-state` needs a title role/live-region and font-weight option to match the React title precisely.
