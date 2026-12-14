# compaction-settings registration

### packages/nsh/harness/Harness.tsx

```ts
import { CompactionSettingsFixture } from "./fixtures/compaction-settings";
  ["compaction-settings", CompactionSettingsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { CompactionSettingsFixture } from "./compaction-settings";
  ["compaction-settings", CompactionSettingsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/openchamber/CompactionSettings.tsx": {
      "module": "src/ui/compaction-settings.tsx",
      "exports": {
        "CompactionSettings": "CompactionSettings"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| compaction-settings | `components/sections/openchamber/CompactionSettings.tsx` | `src/ui/compaction-settings.tsx` | The config is read with `opencodeClient.getConfig(null)` unless `loadConfig` is given (then the config cache is the owner's, and a save does not clear it); the OpenCode version and the write are props (below). `formatCompactNumber` (`lib/numberFormat`, global `Intl`) and the percent labels format through `src/lib/i18n/intl`. The section sits in a view that carries the test id. Not ported: the `console.warn` lines. The fixture shows one config in every state: React's page reads one shared config, so a loading state and per-state configs cannot be drawn beside it; auto off and the open keep menu are interactions. React has no tests of this component. |
```

## Lifted props

- `fetchOpenCodeVersion`: `fetchOpenCodeCompatibility().version` (`lib/opencode/compatibility`); absent, no version (the current `compaction.background` key is read), as React when the check fails.
- `writeCompaction`: `runtimeFetch('/api/config/compaction', { method: 'PUT', body })` (`lib/runtime-fetch`) with one field; absent, every write fails and the field goes back.
- `loadConfig`: the read of `opencodeClient.getConfig(null)` for an owner that holds its own config; absent, the client is used as in React.

## Needs from other units

- settings-section: `SettingsSection` (`title`, `description`, `contentClassName`), `SettingsFieldRow` (`settingsItem`, `label`, `info`), `SettingsCheckboxRow` (`testID` on the checkbox, `settingsItem`, `checked`, `disabled`, `onChange(next)`, `label`, `info`) and `SETTINGS_SELECT_ROW_TRIGGER_CLASS`.
