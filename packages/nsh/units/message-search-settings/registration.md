# Message search settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MessageSearchSettingsFixture } from "./fixtures/message-search-settings";
import { messageSearchSettingsStates } from "../src/ui/message-search-settings.states";

  ["message-search-settings", MessageSearchSettingsFixture],
  ...messageSearchSettingsStates.map(({ id }) => [id, MessageSearchSettingsFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MessageSearchSettingsFixture } from "./message-search-settings";
import { messageSearchSettingsStates } from "../../../src/ui/message-search-settings.states";

  ["message-search-settings", MessageSearchSettingsFixture],
  ...messageSearchSettingsStates.map(({ id }) => [id, MessageSearchSettingsFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/MessageSearchSettings.tsx": {
      "module": "src/ui/message-search-settings.tsx",
      "exports": {
        "MessageSearchSettings": "MessageSearchSettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Message search settings | `packages/ui/src/components/sections/openchamber/MessageSearchSettings.tsx` | `src/ui/message-search-settings.tsx` | The host supplies the saved preference and parsed index responses. The status timer and index actions run in the unit. No colocated React tests. |
```

## Lifted props

- `messageSearchEnabled` and `setMessageSearchEnabled`: the preference and setter from `@/stores/useUIStore`. The preference defaults to off.
- `readMessageSearchStatus(signal)`: supplies the parsed status from `@/lib/messageSearch`; the unit starts in the checking state and stays there when no reader is attached.
- `deleteMessageSearchIndex()`: supplies the parsed post-deletion status from `@/lib/messageSearch`. The unit uses this operation for Delete and Rebuild. A rejected operation shows the error state.

`working` can also reflect an index action already in flight in the host, as in the two static working fixtures.

## Needs from other units

- `settings-section` (W5) supplies `SettingsSection`, `SettingsCheckboxRow`, `SettingsInset`, `SettingsFieldRow`, and `SETTINGS_HELPER_CLASS`. `SettingsCheckboxRow` needs optional `testID`, `checkboxTestID`, `infoTestID`, and `infoContentTestID` props forwarded to its row, checkbox, info button, and tooltip. The row handles Enter and Space, the checkbox handles Space, and the info button retains hover, keyboard focus, tap, and dismissal. Activating either nested control must not also activate the row. The disabled row and checkbox leave the info button reachable.

## Fixture capture

The React component reads one global preference and locale per page, so capture each named case as its fixture alias. Both registries expose the same case IDs. The main `message-search-settings` fixture opens the base case. The React fixture also accepts a case ID in the URL hash; NSH accepts one through `host.params.state`.

The React fixture seeds the real store and answers the component's status and index requests in memory. It starts working cases by activating the real button after the status enables it. The JSON interactions start from the corresponding alias.
