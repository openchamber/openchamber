# settings-page-layout registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SettingsPageLayoutFixture, SettingsPageLayoutMobileFixture } from "./fixtures/settings-page-layout";
```

```tsx
  ["settings-page-layout", SettingsPageLayoutFixture],
  ["settings-page-layout-mobile", SettingsPageLayoutMobileFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SettingsPageLayoutFixture, SettingsPageLayoutMobileFixture } from "./settings-page-layout";
```

```ts
  ["settings-page-layout", SettingsPageLayoutFixture],
  ["settings-page-layout-mobile", SettingsPageLayoutMobileFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsPageLayout.tsx": {
      "module": "src/ui/settings-page-layout.tsx",
      "exports": {
        "SettingsPageLayout": "SettingsPageLayout"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Settings page layout | `sections/shared/SettingsPageLayout.tsx` | `src/ui/settings-page-layout.tsx` on the ported `ScrollableOverlay`: header with plain or element title and description, leading mark and accessory (title truncates), header actions, the save status (error at once, the spinner after 500 ms of saving), the sidebar-named variant (screen-reader heading, actions row or a zero-height status bar), the phone variant (a lone plain title is screen-reader only, the header loses its spacing), `fillHeight`, 840-point centred content with 24/48-point padding below/from a 768-point page (`@3xl`, measured with `onLayout`) | `onBlurCapture` (NSH has no capture-phase focus events); the heading's `tabIndex={-1}` and `data-settings-page-heading` (the focus target the Settings view moves to on navigation; NSH orders focus by the tree); `[&>section:first-of-type]:border-t-0 pt-0` (no child selectors: the first `SettingsSection` drops its own top border, see settings-section); `sticky top-0` of the sidebar-named status bar (it scrolls with the content); `typography-settings-*` as React's computed desktop values (17/21.25 semibold −0.17 tracking, 12.5/18.75), not the touch-pointer sizes of `mobile.css`. No React tests exist for the module |
```

## Lifted props

- `isMobile?: boolean` stands for `lib/device.ts` `useDeviceInfo().isMobile`; absent, `false` (`DEFAULT_DEVICE_INFO`).
- `scrollbarTopClearance?: number` stands for `sections/shared/settingsScrollbarClearance.ts` `SettingsScrollbarTopClearanceContext` (the value `SettingsView` provides); absent, `0`, the context's default.
- `settingsSaveState?: "idle" | "saving" | "error"` stands for `lib/persistence.ts` `getSettingsSaveState()` / `subscribeToSettingsSaveState` (the caller passes the current value); absent, `"idle"`, the module's initial state.

## Needs from other units

- settings-section: React clears the first section's top border and padding through the page's `[&>section:first-of-type]` selector; NSH has no child selectors, so `SettingsSection` needs a way to be told it is first (or to drop its top border itself when first).
- scrollable-overlay: its `verticalTrackStart` is the track's whole top offset (default 8), while React's adds the 8-point inset to it; this unit passes `8 + clearance` to draw React's track.

## Interactions

`units/settings-page-layout/interactions.json` drives the global save state through fixture controls (`settings-page-layout-report-saving`, `-saved`, `-error`): React's fixture calls `reportSettingsSaveState` and holds `error` against its 6-second reset, NSH's sets the lifted prop.
