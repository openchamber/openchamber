# behavior-page registration

### packages/nsh/harness/Harness.tsx

```ts
import { BehaviorPageFixture } from "./fixtures/behavior-page";
  ["behavior-page", BehaviorPageFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { BehaviorPageFixture } from "./behavior-page";
  ["behavior-page", BehaviorPageFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/behavior/BehaviorPage.tsx": {
      "module": "src/ui/behavior-page.tsx",
      "exports": {
        "BehaviorPage": "BehaviorPage"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| behavior-page | `components/sections/behavior/BehaviorPage.tsx` | `src/ui/behavior-page.tsx` | The host supplies prompt I/O, response style data, preset instructions, and window focus. The native page serializes edits, preserves the latest draft, and refreshes an unedited prompt from disk. |
```

## Lifted props

- `requestAgentsMd`: `runtimeFetch('/api/behavior/agents-md', …)` with `remoteDirectoryHeaders(directory)` (`lib/runtime-fetch`, `lib/locations/location`), GET and PUT.
- `loadResponseStyleSettings`: `loadResponseStyleSettings(directory, signal)` (`lib/responseStyle`); absent, `loadDesktopSettings()` (React's local path).
- `writeBehaviorSettings`: the remote `PUT /api/behavior/settings` or `updateDesktopSettings` React chooses by `remoteHeaders`; absent, `updateDesktopSettings` (the local path).
- `presetInstructions`: `getResponseStylePresetInstructions` (`lib/responseStyle`).
- `directory`: `isVSCodeRuntime() ? null : useSettingsTarget('opencode', 'machine').routeDirectory` (`lib/desktop`, `lib/settings/machine-target`): a change reads the page again.
- `autosave`: `useAutosave` (`components/sections/shared/SettingsAutosave`), given the page's save routine; it returns `requestSave` and `onBlurCapture`.
- `watchAgentsMdFocus`: host subscription for the window focus and visibility events that trigger a reread. Without it the native app's active lifecycle is used.

## Needs from other units

- settings-page-layout: `SettingsPageLayout` with React's `title`, `namedBySidebar`, and children; `testID` on its root.
- settings-section: `SettingsSection` (`title`, `info` as text or an element, `settingsItem`, `contentClassName`), `SettingsCheckboxRow` (`checked`, `onChange(next)`, `disabled`, `label`, `ariaLabel`), `SettingsFieldRow` (`label`, `alignEnd`), and `SETTINGS_SELECT_ROW_TRIGGER_CLASS`.
- Textarea uses native sizing instead of HTML `rows`; focus leaving either textarea wrapper requests a save. The Unavailable text uses a polite live region.
