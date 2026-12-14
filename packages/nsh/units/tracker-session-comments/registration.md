## `packages/nsh/harness/Harness.tsx`

```tsx
import { TrackerSessionCommentsFixture } from "./fixtures/tracker-session-comments";
  ["tracker-session-comments", TrackerSessionCommentsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { TrackerSessionCommentsFixture } from "./tracker-session-comments";
  ["tracker-session-comments", TrackerSessionCommentsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/integrations/TrackerSessionComments.tsx": {
      "module": "src/ui/tracker-session-comments.tsx",
      "exports": {
        "TrackerSessionComments": "TrackerSessionComments"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Tracker session comments | `sections/integrations/TrackerSessionComments.tsx` | `src/ui/tracker-session-comments.tsx` | The host supplies save feedback through `reportSettingsSaveState`; the parent tracker settings page owns capability gating. |
```

## Lifted props

- `reportSettingsSaveState?: (state: "saved" | "error") => void` supplies the save notification action from `@/lib/persistence`. Without it, the row still saves or rolls back. The host can use the callback to update the shared save indicator.

## Needs from other units

- `settings-section` supplies `SettingsFieldRow` and `SETTINGS_FIELDS_STACK_CLASS`. `SettingsFieldRow` needs to forward `infoTriggerTestID` and `infoContentTestID` to the hint trigger and popup for the interaction lane. The hint is a localized button with an expanded state. It opens on hover, keyboard focus, and press, toggles on Enter or Space, and dismisses on Escape or an outside press. The trigger retains keyboard focus on Escape.

## React coverage

The unit has no colocated React test file. `TrackerSettings.test.tsx` checks that the parent reads preferences only for trackers with the capability. The NSH test covers the mounted case by checking the provider ID of the read and the rendered switch. The parent owns the hidden case.

Both fixtures use the French catalog. The RTL frame changes the layout direction while keeping the same catalog. Pending writes and their checked values are reached by pressing the real switch, using the results supplied by the fixture's tracker API.

The React fixture tags the hint in its portal under `document.body`. The portal stays there so React can remove it when the hint closes.
