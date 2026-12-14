# packages/nsh/harness/Harness.tsx

```tsx
import { CustomEndpointFieldsFixture } from "./fixtures/custom-endpoint-fields";
  ["custom-endpoint-fields", CustomEndpointFieldsFixture],
```

# packages/nsh/reference/react/fixtures/index.ts

```tsx
import { CustomEndpointFieldsFixture } from "./custom-endpoint-fields";
  ["custom-endpoint-fields", CustomEndpointFieldsFixture],
```

# packages/nsh/ui-units.json

```json
    "components/sections/classification/CustomEndpointFields.tsx": {
      "module": "src/ui/custom-endpoint-fields.tsx",
      "exports": {
        "CustomEndpointFields": "CustomEndpointFields"
      }
    },
```

# packages/nsh/DOCUMENTATION.md

```markdown
| Custom endpoint fields | `packages/ui/src/components/sections/classification/CustomEndpointFields.tsx` | `src/ui/custom-endpoint-fields.tsx`: draft and saved tests, masked replacement key, save, removal, and read-only pins | Classification target and routing API are supplied through props. NSH uses native text input settings for the browser's URL, spelling, and password attributes. |
```

## Lifted props

- `customEndpoint`, `setCustomEndpoint`, and `clearCustomEndpoint` come from the routing store selected by `components/sections/classification/classification-target.ts`. The owning screen supplies the saved snapshot and binds both operations to the same target. Without a snapshot the editor starts empty; without handlers it has no persistence.
- `directory` comes from `ClassificationTarget` in `components/sections/classification/classification-target.ts`. Without a directory, the test operation uses the default routing target.
- `testClassifier` forwards the operation from `lib/routing/routingApi.ts` to `ClassifierTestButton` with the supplied directory. When the operation is absent, the Test button uses its own default.

## Needs from other units

- `settings-section`: `SettingsSection`, `SettingsFieldRow`, `SettingsChipGroup`, and `SETTINGS_DESCRIPTION_CLASS`. Sections and field rows take `infoTestID` and `infoPopupTestID` for the hint trigger and content. Sections, field rows, and chip groups take `testID`; each chip option takes `testID` for its button. The group uses React's `aria-label`. The shared hint handles hover, keyboard focus, tap, Escape, and outside dismissal. The chip buttons handle Tab, Enter, and Space with keyboard-visible focus.
- `classifier-test-button`: `ClassifierTestButton` takes the React `draft`, `disabled`, and `savedCustom` props, the lifted `testClassifier` operation, `testID` on the button, and `statusTestID` on its live result. The child owns its testing and result states. Its idle status paragraph takes no height in React.
- The form uses `nsh/base`'s `Input` with the shared `FIELD_SURFACE` and `FieldEdges`. The landed `Input` wrapper does not forward the native `masked`, `keyboardType`, and `submitBehavior` props needed for the same editing and Return behavior.

## Fixture states

The static frames cover unset, saved Decisions, redacted, legacy System One at narrow width, and both read-only formats. The RTL frame uses a long model name and a long URL. `interactions.json` drives the same mounted components into the busy, error, edited, hint, keyboard focus, and translated Arabic states. Busy and error come from the results of real form actions against fixture callbacks.
