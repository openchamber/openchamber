# Session retention settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionRetentionSettingsFixture } from "./fixtures/session-retention-settings";
  ["session-retention-settings", SessionRetentionSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionRetentionSettingsFixture } from "./session-retention-settings";
  ["session-retention-settings", SessionRetentionSettingsFixture],
```

## packages/nsh/reference/react/vite.config.mjs

Import the plugin and append its call to the existing `plugins` list. Its import redirects apply only to this fixture's copies of the original React modules, so each frame gets its own settings and cleanup stores.

```js
import { sessionRetentionSettingsFixturePlugin } from "./fixtures/session-retention-settings-plugin.mjs";
  plugins: [react(), sessionRetentionSettingsFixturePlugin()],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/SessionRetentionSettings.tsx": {
      "module": "src/ui/session-retention-settings.tsx",
      "exports": {
        "SessionRetentionSettings": "SessionRetentionSettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Session retention settings | `sections/openchamber/SessionRetentionSettings.tsx` | `src/ui/session-retention-settings.tsx`: targets, expiry action, period, auto-cleanup, and manual cleanup feedback | The caller supplies the session cleanup hook result and retention clock reset. NSH uses its native numeric field and hover help for HTML `title` text. |
```

## Lifted props

- `cleanup` comes from `@/hooks/useSessionAutoCleanup` called with `{ autoRun: false }`. Pass its `candidates`, `isRunning`, `runCleanup`, `action`, and `status`. Without the hook result, the component shows the initial loading text, takes the action from the settings store, and has no manual runner.
- `resetRetentionClock` comes from `@/sync/session-retention`. It clears the retained clock when automatic cleanup is enabled. The admitted UI store still clears `autoDeleteLastRunAt`.
- `isMobile` represents `useDeviceInfo().isMobile` from `@/lib/device`, which the React `NumberInput` reads internally. In NSH the default uses the phone or pad idiom.

`settings` can supply controlled preferences and setters for an independent owner. When absent, the component binds the admitted `@/stores/useUIStore` directly.

## Needs from other units

- `settings-section` supplies `SettingsSection`, `SettingsCheckboxRow`, `SettingsFieldRow`, `SettingsChipGroup`, and the five `SETTINGS_*` class constants imported by this unit.
- The fixture uses `testID` on the section, checkbox and field rows, and chip group. Each checkbox needs `${testID}-checkbox` on its accessible box, and each chip option's `testID` goes on its button.
- `infoTestID` identifies the info trigger on `SettingsSection`, `SettingsFieldRow`, and `SettingsCheckboxRow`. The popup uses `${infoTestID}-popup`. The shared trigger opens on pointer rest, keyboard focus, and press; Escape and outside press dismiss it. The nested hint and checkbox handle their own activation so the row doesn't toggle a second time.
- Field rows use their container width to switch to the wide layout at 576 px. The 600 px cases exercise this alongside the narrow stacked layout.

## Fixture and runtime scope

Both fixtures use Arabic for the visual matrix. The layout directions are explicit so the same labels exercise both flow directions. `case` selects a full state ID when playing an interaction. `locale=en` selects English for the behavior assertions. The reference runs the real component, preference setters, and candidate calculation with scoped fixture stores. Its manual runner supplies deterministic cleanup outcomes at the runtime boundary.

Web, Electron, VS Code, hosted mobile, and Capacitor keep the React settings. NSH owns the ported controls and feedback. The host retains ownership of session selection, cleanup execution, and the persisted clock.
