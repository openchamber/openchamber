# desktop-machine-connection-dialog registration

### packages/nsh/harness/Harness.tsx

```ts
import { DesktopMachineConnectionDialogFixture } from "./fixtures/desktop-machine-connection-dialog";
  ["desktop-machine-connection-dialog", DesktopMachineConnectionDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { DesktopMachineConnectionDialogFixture } from "./desktop-machine-connection-dialog";
  ["desktop-machine-connection-dialog", DesktopMachineConnectionDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/remote-instances/DesktopMachineConnectionDialog.tsx": {
      "module": "src/ui/desktop-machine-connection-dialog.tsx",
      "exports": {
        "DesktopMachineConnectionDialog": "DesktopMachineConnectionDialog"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| desktop-machine-connection-dialog | `components/sections/remote-instances/DesktopMachineConnectionDialog.tsx` | `src/ui/desktop-machine-connection-dialog.tsx` | The screen-reader-only description (`sr-only`) is the dialog's `accessibilityDescription`. The last chosen method is kept while the dialog closes, as React's `lastMethod` state. The method labels and help texts are React's keys written out per method (React builds them from a template string). The fixture shows one dialog at a time, by the `state` parameter. React has no tests of this component. |
```

## Lifted props

None.

## Needs from other units

- settings-section: `SettingsChipGroup` (`value`, `aria-label`, `options` with `disabled`, `onChange`, `testID`), with each chip's test id `${testID}-${value}`; the interactions and the behavior test press `…-methods-<method>`, and the React fixture tags its chips the same way.
- settings-stacked-panels: `SettingsStackedPanels` (`focusOnShow`, `active`, `panels` as `[key, element]` pairs).
