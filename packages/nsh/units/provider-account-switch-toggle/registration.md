## `packages/nsh/harness/Harness.tsx`

```tsx
import { ProviderAccountSwitchToggleFixture } from "./fixtures/provider-account-switch-toggle";

  ["provider-account-switch-toggle", ProviderAccountSwitchToggleFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ProviderAccountSwitchToggleFixture } from "./provider-account-switch-toggle";

  ["provider-account-switch-toggle", ProviderAccountSwitchToggleFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/providers/ProviderAccountSwitchToggle.tsx": {
      "module": "src/ui/provider-account-switch-toggle.tsx",
      "exports": {
        "ProviderAccountSwitchToggle": "ProviderAccountSwitchToggle"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Provider account switch toggle | `packages/ui/src/components/sections/providers/ProviderAccountSwitchToggle.tsx` | `src/ui/provider-account-switch-toggle.tsx` | The runtime owner supplies the load and save state and handles persistence, including the legacy settings fallback. The React component has no adjacent tests. |
```

## Lifted props

- `enabled` is the authoritative value returned by `@/lib/runtime-fetch`, or the provider's membership in `accountSwitchProviders` from `@/lib/persistence` on the legacy route. It defaults to `null` while loading.
- `pending` is true while a save through either of those modules is outstanding. It defaults to false. Keep the last confirmed `enabled` value during the write.
- `error` reports a load or save failure from the same modules. It defaults to false. For a failed load leave `enabled` null, and for a failed save keep the last confirmed value.
- `onEnabledChange(checked)` requests a write for the `providerId` and `directory` already supplied by the caller. The caller owns `@/lib/runtime-fetch`, legacy route detection using `@/lib/locations/location`, `@/lib/persistence`, `@/lib/runtime-switch` instance checks and `zod` response validation. Without a handler, the value does not change.

## Needs from other units

`settings-section` is absent from the writer base. The port uses its `SettingsCheckboxRow` export with React's props. For parity tests, the row needs to accept `testID` and expose the row under that ID, with `-checkbox`, `-checkbox-mark`, `-label`, `-description`, `-info` and `-info-tooltip` on the corresponding parts. Only the checkbox mark, description and open tooltip are conditional.

The row is a toggle button. Tab reaches the row, the checkbox, then the info button. Space or Enter on the row toggles once, Space on the checkbox toggles once, and Enter on the checkbox leaves it unchanged. The row and checkbox leave the tab order and ignore presses while disabled. The info button stays enabled, has the localized info name, exposes whether its explanation is expanded, and opens on keyboard focus, hover or a press. Escape, a second activation or a press outside dismisses it. These behaviors and the checkbox's focus and hover styles belong to `SettingsCheckboxRow` and its children.

## Fixture setup

Both fixtures use French. The narrow borrow label wraps, and the RTL frame mirrors the same row with an explicit direction. The React fixture stubs the setting endpoint and invokes the real row for the pending and save failure snapshots after the first read enables it. The open explanations are produced by the interaction steps.
