# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AppLinkSecuritySettingsEmptyFixture, AppLinkSecuritySettingsFixture, AppLinkSecuritySettingsTranslatedFixture } from "./fixtures/app-link-security-settings";
  ["app-link-security-settings", AppLinkSecuritySettingsFixture],
  ["app-link-security-settings-empty", AppLinkSecuritySettingsEmptyFixture],
  ["app-link-security-settings-translated", AppLinkSecuritySettingsTranslatedFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { AppLinkSecuritySettingsEmptyFixture, AppLinkSecuritySettingsFixture, AppLinkSecuritySettingsTranslatedFixture } from "./app-link-security-settings";
  ["app-link-security-settings", AppLinkSecuritySettingsFixture],
  ["app-link-security-settings-empty", AppLinkSecuritySettingsEmptyFixture],
  ["app-link-security-settings-translated", AppLinkSecuritySettingsTranslatedFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/AppLinkSecuritySettings.tsx": {
      "module": "src/ui/app-link-security-settings.tsx",
      "exports": {
        "AppLinkSecuritySettings": "AppLinkSecuritySettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| App link security settings | `packages/ui/src/components/sections/openchamber/AppLinkSecuritySettings.tsx` | `src/ui/app-link-security-settings.tsx`: lists trusted schemes and revokes trust through the shared store | The web settings-search `data-settings-item` anchor has no Native Shell selector. |
```

## Lifted props

None. `@/stores/appLinkTrustStore` is already admitted and supplies both the list and its removal action.

## Needs from other units

`settings-section` (W5) supplies the section layout and accepts JSX in `title` and `description`, as in React.

## Fixture cases

The base fixture has wide, narrow and RTL frames observing the same populated store. The empty and Arabic cases have their own fixture entries because the component reads a singleton trust store and a global locale. Removing the last scheme also reaches the empty state from the base fixture.

The remove controls are always enabled when rendered. Tab moves through them in list order; Enter and Space activate the focused button. The button's accessible name includes the full scheme, even when the visible scheme is truncated. The React component has no loading or error branch and no colocated tests.
