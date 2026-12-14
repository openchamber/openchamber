## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionCostSettingsFixture, sessionCostSettingsFixtures } from "./fixtures/session-cost-settings";

  ["session-cost-settings", SessionCostSettingsFixture],
  ...sessionCostSettingsFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SessionCostSettingsFixture, sessionCostSettingsFixtures } from "./session-cost-settings";

  ["session-cost-settings", SessionCostSettingsFixture],
  ...sessionCostSettingsFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/SessionCostSettings.tsx": {
      "module": "src/ui/session-cost-settings.tsx",
      "exports": {
        "SessionCostSettings": "SessionCostSettings"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Session cost settings | `sections/openchamber/SessionCostSettings.tsx` | `src/ui/session-cost-settings.tsx` | The host supplies the saved preferences and writes. The shared number input uses its native numeric keyboard and has no separate decimal keyboard prop. |
```

## Lifted props

| Prop | Source | When omitted |
|---|---|---|
| `sessionCostSettings` | `selectSessionCostSettings` from `@/stores/useSessionCostSettingsStore` | The section starts with alerts off and amounts of 5 and 20 USD, and reflects changes locally. A host supplying this prop applies each accepted patch to its own settings snapshot. |
| `saveSessionCostSettings` | `writeSessionCostSettings` from `@/stores/useSessionCostSettingsStore` and `updateDesktopSettings` from `@/lib/persistence` | No host write. Enable changes contain one boolean. A valid threshold change contains both amounts in one patch. |
| `isMobile` | `useDeviceInfo` from `@/lib/device`, read by React's `NumberInput` | The editable desktop number input. `true` shows the step-only mobile input. |

## Needs from other units

- `settings-section`: `SettingsSection`, `SettingsFieldRow`, and `SettingsCheckboxRow` from `src/ui/settings-section.tsx`. Keep the section's 12 pt content gap, the field-row layout switch at the 576 pt container breakpoint, and the `sessions.cost-alerts` anchor. Section and field rows use `testID` on their outer views. The checkbox row uses `testID` on its pressable row, `${testID}-checkbox` on its nested checkbox (the shared checkbox derives `-mark` when checked), `${testID}-info` on the hint trigger, and `${testID}-info-popup` on the tooltip. The hint opens on hover, keyboard focus or press and dismisses on Escape or an outside press. The row and checkbox stay separate tab stops and toggle only once.
- `number-input`: the landed `label` prop carries React's `aria-label`. The landed stepper fixes the keyboard to `numeric`; it would need to expose a decimal keyboard option to carry React's `inputMode="decimal"` through to `Input`.

## Fixture coverage

The React component reads one runtime-scoped Zustand store. Each named fixture variant gets its own mount and seeds that store, so the disabled, enabled, minimum, wide, narrow, Arabic RTL and mobile captures can be read independently. The default capture uses `session-cost-settings`; each other state ID is also a fixture alias in both registries. `interactions.json` supplies the transient states, including the unsaved error, the hidden and restored draft, and open hints. The default layout artifacts are read by the headless layout checks. There are no React test files beside `SessionCostSettings.tsx`.
