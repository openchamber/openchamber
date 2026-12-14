# settings-color-field

## packages/nsh/harness/Harness.tsx

```tsx
import { SettingsColorFieldFixture } from "./fixtures/settings-color-field";

  ["settings-color-field", SettingsColorFieldFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SettingsColorFieldFixture } from "./settings-color-field";

  ["settings-color-field", SettingsColorFieldFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsColorField.tsx": {
      "module": "src/ui/settings-color-field.tsx",
      "exports": {
        "SettingsColorField": "SettingsColorField"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| SettingsColorField | `components/sections/shared/SettingsColorField.tsx` | `src/ui/settings-color-field.tsx` | Chromium's color chooser and title tooltips live outside the reference DOM. NSH uses an anchored color picker with saturation, brightness, hue and hex, and native tooltips. The picker chrome and Chromium's eyedropper and format switch are not ported. The React module has no colocated tests. |
```

## Lifted props

None. `labels`, `presets`, and `legacyCss` are React props. `colorPresets` is already admitted.

## Needs from other units

None. The inline hex field uses `nsh/base`'s `Input` so the same test ID targets the visible field and editable textbox. The field shares the landed Input's surface and edge styles.

## Picker verification

The browser's chooser is outside the DOM. The shared script leaves the field in a comparable state by opening the chooser and dismissing it with Escape. The headless tests also check the open NSH picker, its starting color, hex entry and picking from the color area.
