# session-goal-checker-field registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SessionGoalCheckerFieldFixture } from "./fixtures/session-goal-checker-field";
  ["session-goal-checker-field", SessionGoalCheckerFieldFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionGoalCheckerFieldFixture } from "./session-goal-checker-field";
  ["session-goal-checker-field", SessionGoalCheckerFieldFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/openchamber/SessionGoalCheckerField.tsx": {
      "module": "src/ui/session-goal-checker-field.tsx",
      "exports": {
        "SessionGoalCheckerField": "SessionGoalCheckerField",
        "SessionGoalMaxTurnsField": "SessionGoalMaxTurnsField",
        "SessionGoalAuditTimeoutField": "SessionGoalAuditTimeoutField"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Session goal checker fields | `sections/openchamber/SessionGoalCheckerField.tsx` | `src/ui/session-goal-checker-field.tsx`: `SessionGoalCheckerField` (Jev or the small model, read from and written to `useUIStore`; the small model shown while Jev is unavailable; the access note or the small model note with its links to the small model setting and Jev's set-up) and `SessionGoalMaxTurnsField` (the turn limit's number input and its reset to the default) | The reset's `title` is a tooltip. The fixture's Jev-available and changed-limit states are behavior-only (`host.params.behavior`): React reads Jev's availability from the routing store, which the reference fixture does not seed |
```

## Lifted props

| Prop | Of | Stands for | Absent |
|---|---|---|---|
| `jevAvailable?: boolean` | `SessionGoalCheckerField` | `useRoutingStore(selectSafetyNetAvailable)` (`stores/useRoutingStore.ts`) | `false` |
| `canSetUpJev?: boolean` | `SessionGoalCheckerField` | `!useEnterpriseMode()` (`stores/useEnterprisePolicyStore.ts`) | `true` |
| `openClassificationProviders?: () => void` | `SessionGoalCheckerField` | `openClassificationProviders` (`components/sections/classification/classifierSources.ts`) | Nothing opens |

## Needs from other units

- jev-access-note: `JevAccessNote` and `SettingsInlineLink({ onClick, children })` usable inline inside a `Text`.
- settings-section: `SettingsFieldRow` (with `testID`), `SettingsChipGroup` (with `testID`), and the class constants `SETTINGS_HELPER_CLASS`, `SETTINGS_ICON_BUTTON_CLASS`, `SETTINGS_NUMBER_INPUT_CLASS`, `SETTINGS_NUMBER_STEPPER_ROW_CLASS`.
