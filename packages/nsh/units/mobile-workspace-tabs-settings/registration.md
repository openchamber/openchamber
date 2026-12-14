## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileWorkspaceTabsSettingsFixture } from "./fixtures/mobile-workspace-tabs-settings";
  ["mobile-workspace-tabs-settings", MobileWorkspaceTabsSettingsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileWorkspaceTabsSettingsFixture } from "./mobile-workspace-tabs-settings";
  ["mobile-workspace-tabs-settings", MobileWorkspaceTabsSettingsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/MobileWorkspaceTabsSettings.tsx": {
      "module": "src/ui/mobile-workspace-tabs-settings.tsx",
      "exports": {
        "MobileWorkspaceTabsSettings": "MobileWorkspaceTabsSettings"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Mobile workspace tabs settings | `sections/openchamber/MobileWorkspaceTabsSettings.tsx` | `src/ui/mobile-workspace-tabs-settings.tsx`: tab order, visibility, and the last-visible-tab lock use the shared UI store; controls come from the settings section and sortable visibility list. | Phone extension eligibility comes in as `extensions` because `lib/guests/phone.ts` is outside the NSH shared-module list. |
```

## Lifted props

- `extensions?: readonly PluginContextPanelMode[]` is the result of `phoneGuestPanelModes(guests)` from `@/lib/guests/phone`. Omit it for the built-in tabs only. Names still come from the admitted guest store, with the plugin ID as the fallback. The admitted UI store owns persistence.

## Needs from other units

- `settings-section`: forward `testID` to the section and derive `-title`, `-info`, and `-info-tooltip` for its heading, info trigger, and popup. The info button is named "More information"; click and keyboard activation toggle it, hover opens it, and Escape or an outside press dismisses it. Match the first-child spacing and the wrapped title on narrow frames.
- `settings-sortable-visibility-list`: forward `testID` to the list and derive `-${item.id}-row`, `-${item.id}-reorder`, `-${item.id}-reorder-tooltip`, `-${item.id}-toggle`, `-${item.id}-checkbox`, and `-${item.id}-label`. In each row, Tab reaches the reorder button, the row toggle, and then the checkbox; the locked toggle and checkbox are skipped. The reorder button keeps focus after a keyboard drop or cancellation. Space picks up or drops, arrows move vertically, and Escape cancels. Enter and Space toggle the focused row; Space toggles the nested checkbox. Reorder hints close while dragging. The shared controls own focus, hover, pressed styling, drag gestures, and announcements.

## Fixture states

The 3 initial frames share the device-local settings store. The preset buttons reseed that same store in both fixtures, which lets the interaction lanes capture defaults, an all-hidden saved value, and Arabic. The initial catalog includes a long extension name and a descriptor missing its name to exercise the ID fallback. React always renders the list, including while its extension catalog is idle, loading, or failed, so it has no separate empty, loading, or error view.
