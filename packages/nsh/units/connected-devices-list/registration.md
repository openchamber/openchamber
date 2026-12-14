# connected-devices-list registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ConnectedDevicesListFixture } from "./fixtures/connected-devices-list";
  ["connected-devices-list", ConnectedDevicesListFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ConnectedDevicesListFixture } from "./connected-devices-list";
  ["connected-devices-list", ConnectedDevicesListFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/remote-instances/ConnectedDevicesList.tsx": {
      "module": "src/ui/connected-devices-list.tsx",
      "exports": {
        "ConnectedDevicesList": "ConnectedDevicesList"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "smartphone",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_smartphone from "./smartphone.svg";
  "smartphone": icon_smartphone,
```

## packages/nsh/DOCUMENTATION.md

```md
| Connected devices list | `packages/ui/src/components/sections/remote-instances/ConnectedDevicesList.tsx` | `src/ui/connected-devices-list.tsx` | Native rows have no `listitem` role. Revoke includes the access method and timestamp in its accessible name because Button does not forward a separate description. The HTML `title` uses a native tooltip, so the browser-owned bubble is not captured in the paired layout. |
```

## Lifted props

- `formatDateTimeForPreference` from `@/lib/timeFormat` formats same-day timestamps. If omitted, NSH's `DateTimeFormat` uses the current language and the admitted UI store's clock preference.

## Needs from other units

- `Button` in `src/ui/button.tsx` needs to forward `accessibilityDescription` to its pressable view to match React's separate name and description. Until then the name includes both strings so a screen reader can distinguish access methods for devices with the same name.
