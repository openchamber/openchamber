## `packages/nsh/harness/Harness.tsx`

```tsx
import { PreviewDomainFieldFixture } from "./fixtures/preview-domain-field";
  ["preview-domain-field", PreviewDomainFieldFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { PreviewDomainFieldFixture } from "./preview-domain-field";
  ["preview-domain-field", PreviewDomainFieldFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/machines/PreviewDomainField.tsx": {
      "module": "src/ui/preview-domain-field.tsx",
      "exports": {
        "PreviewDomainField": "PreviewDomainField"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Preview domain field | `packages/ui/src/components/sections/machines/PreviewDomainField.tsx` | `src/ui/preview-domain-field.tsx` | The caller supplies `usePreviewDomain`'s result, which owns validation and persistence. NSH represents `role="status"` as a polite live region. No React tests are colocated with the field. |
```

## Lifted props

- `previewDomain` holds the return value of `@/hooks/usePreviewDomain`. The caller owns the draft, validation, load and save states, and persistence. An omitted result shows the disabled empty field from the initial React render.

## Needs from other units

- `settings-section`: `SettingsStackedField` with `label`, `settingsItem`, and inline `children`. Its control row caps at 384 px, centers items vertically, and places the status messages next to the field with 8 px gaps.
- `input`: the landed component does not expose a URL keyboard, explicit LTR direction, a native text length limit, or a textbox test ID on the editable node. This port uses `nsh/base`'s `Input` with the landed `FIELD_SURFACE` and `FieldEdges`.

## Input behavior

- The only control is a textbox named by `settings.machines.previewDomain`. Click or Tab focuses it when enabled, and its own edge brightens. Hover adds the field's hover fill while it is unfocused. Disabled fields are dimmed and are skipped by Tab.
- Enter releases focus and takes the same save path as Tab or clicking away. Typing updates the draft and clears the validation message. Both errors can appear after a save fails and the next draft is invalid.
- The reference fixture stages each real hook through its settings endpoint. It applies the seed edits and blurs the actual textbox before exposing the test IDs. All rows use French; the RTL frame mirrors the layout while keeping the URL left to right.
