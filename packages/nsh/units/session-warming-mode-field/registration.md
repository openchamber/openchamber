# session-warming-mode-field registration

### packages/nsh/harness/Harness.tsx

```tsx
import { sessionWarmingModeFieldFixtures } from "./fixtures/session-warming-mode-field";
  ...sessionWarmingModeFieldFixtures,
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { sessionWarmingModeFieldFixtures } from "./session-warming-mode-field";
  ...sessionWarmingModeFieldFixtures,
```

### packages/nsh/ui-units.json

```json
    "components/sections/openchamber/SessionWarmingModeField.tsx": {
      "module": "src/ui/session-warming-mode-field.tsx",
      "exports": {
        "SessionWarmingModeField": "SessionWarmingModeField"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Session warming mode field | `sections/openchamber/SessionWarmingModeField.tsx` | `src/ui/session-warming-mode-field.tsx`: the Off / All sessions / Chosen sessions chips, disabled states from the config and per-session store, duration select, and optimistic saving | The React fixtures use separate aliases for singleton store and config state. Native reads per-session state through lifted props and defaults to the same config client. |
```

## Lifted props

All stand for `stores/useSessionWarmingStore.ts`, which is not admitted:

- `perSessionStatus?: "loading" | "ready" | "unavailable"` (`state.status`). Absent: `"ready"`.
- `perSessionEnabled?: boolean` (`state.enabled`). Absent: false.
- `perSessionMinutes?: number` (`state.minutes`). Absent: 60, the store's initial value.
- `onSetMode?: (mode) => Promise<void>` (`state.setMode`). Absent: nothing is written.
- `onSetMinutes?: (scope, minutes) => Promise<void>` (`state.setMinutes`). Absent: nothing is written.
- `readConfig`: override the config reader for the isolated fixture. The default is `opencodeClient.getConfig(null)`.

## Behavior coverage

The real React field has no colocated test. The native cases exercise disabled/pressed semantics, mode writes, duration writes scoped to the selected mode, and keyboard activation and Escape. The select takes focus before opening and restores it when dismissed; chips are enabled buttons with a pressed state, not radios. The singleton fixture aliases seed ready, pending, failed, unavailable, unlisted duration, narrow and Arabic RTL presentations on both sides.

## Needs from other units

- `settings-section` (W5): `SettingsFieldRow`, `SettingsChipGroup` (with `aria-label`, `value`, `onChange`, `options` of `{ value, label, disabled, testID }`) and `SETTINGS_SELECT_ROW_TRIGGER_CLASS`, imported from `./settings-section`. Forward the optional option `testID` to its actual button.
- Shared modules: admit `stores/useSessionWarmingStore.ts`, so the unit reads the store through the binding and imports `WARMING_DURATION_STEPS`.
