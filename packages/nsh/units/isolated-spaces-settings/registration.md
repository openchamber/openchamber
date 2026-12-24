# Isolated spaces settings

## `packages/nsh/harness/Harness.tsx`

```tsx
import { IsolatedSpacesSettingsFixture } from "./fixtures/isolated-spaces-settings";
  ["isolated-spaces-settings", IsolatedSpacesSettingsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { IsolatedSpacesSettingsFixture } from "./isolated-spaces-settings";
  ["isolated-spaces-settings", IsolatedSpacesSettingsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/IsolatedSpacesSettings.tsx": {
      "module": "src/ui/isolated-spaces-settings.tsx",
      "exports": {
        "IsolatedSpacesSettings": "IsolatedSpacesSettings"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Isolated spaces settings | `components/sections/openchamber/IsolatedSpacesSettings.tsx` | `src/ui/isolated-spaces-settings.tsx` | The host supplies the existing switch, idle policy and journey operations. The UI preserves the authoritative turn-off check, confirmation and partial failures. |
```

## Lifted props

- `readSpacesSwitch`, `setSpacesSwitch`, `readSpaceIdleStop` and `setSpaceIdleStop`: existing `lib/spaces/spaces-api` operations. A missing read leaves the idle row absent and the stop check unknown. A missing write cannot report success.
- `formatSpaceFailure` and `formatSwitchError`: `components/session/spaces/spaceFailureText`. Without a formatter the adapter message is shown through the existing unexpected-failure translation.
- `spacesWithoutProject`, `refreshSpacesJourney` and `forgetForSwitchOff`: journey store results and operations. The list defaults to no known spaces. Rows whose containers are missing stay absent.
- `resetSpaceModelAccess`: `lib/spaces/space-model-offer`. It is called after the server confirms the switch is off.
- `reportSettingsSaveState`: settings save feedback from `lib/persistence`. Nothing shows a synthetic saved state without a successful write.
- `places`: the props of `SpacePlacesSettings`; its `failureText` also words the rows without a project.
- `enabled`, `setIsolatedSpacesEnabled`, and `isMobile`: optional overrides for fixture or host binding. They otherwise use the admitted UI store.

## Integration notes

- Both fixtures select one named state: `host.params.state` on NSH, `?state=<id>` in React. The real React component uses a global switch store, so independent switch variants cannot share a fixture window. Default captures require the disabled section and toggle.
- `SettingsSection`, `SpacePlacesSettings` and `SpaceRow` own their child controls. The fixtures make no real container or network calls. This port changes no containment, credential handling or server authorization.
- NSH uses an assertive live region for the warning instead of React's DOM alert element.
