# Browser device bar registration

## packages/nsh/harness/Harness.tsx

```tsx
import { BrowserDeviceBarFixture } from "./fixtures/browser-device-bar";
  ["browser-device-bar", BrowserDeviceBarFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { BrowserDeviceBarFixture } from "./fixtures/browser-device-bar";
  ["browser-device-bar", BrowserDeviceBarFixture],
```

## packages/nsh/ui-units.json

```json
    "components/browser/BrowserDeviceBar.tsx": {
      "module": "src/ui/browser-device-bar.tsx",
      "exports": {
        "BrowserDeviceBar": "BrowserDeviceBar"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "anticlockwise-2",
  "contrast-2",
  "moon",
  "sun",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_anticlockwise_2 from "./anticlockwise-2.svg";
import icon_contrast_2 from "./contrast-2.svg";
import icon_moon from "./moon.svg";
import icon_sun from "./sun.svg";
  "anticlockwise-2": icon_anticlockwise_2,
  "contrast-2": icon_contrast_2,
  "moon": icon_moon,
  "sun": icon_sun,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Browser device bar | `packages/ui/src/components/browser/BrowserDeviceBar.tsx` | `src/ui/browser-device-bar.tsx` | The preset popup uses the native Select's keyboard handling. It lacks React's Ctrl+N/P aliases. There is no co-located React test. |
```

## Lifted props

None. Viewport logic comes from the admitted `@/lib/browser/viewport` module. Both fixtures use French, with a separate right-to-left frame.

## Needs from other units

- `src/ui/select.tsx` exposes an `options` array and `renderValue`. The port uses that API for React's `SelectContent`, `SelectItem`, `SelectTrigger`, and `SelectValue` children. The shared Select still needs Ctrl+N/P navigation to match React.
- `src/ui/action-toolbar/action-toolbar.tsx` owns the rotate button. It has no tooltip ID or controlled open prop, so only the scheme tooltips have popup IDs for replay. Its focus style changes the icon color; React also adds the hover fill on keyboard focus.
