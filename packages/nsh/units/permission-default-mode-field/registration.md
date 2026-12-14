# permission-default-mode-field registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PermissionDefaultModeFieldFixture } from "./fixtures/permission-default-mode-field";
  ["permission-default-mode-field", PermissionDefaultModeFieldFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PermissionDefaultModeFieldFixture } from "./permission-default-mode-field";
  ["permission-default-mode-field", PermissionDefaultModeFieldFixture],
```

## packages/nsh/src/ui/icons/names.json

```json
  "shield-check",
  "shield-star",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_shield_check from "./shield-check.svg";
import icon_shield_star from "./shield-star.svg";
  "shield-check": icon_shield_check,
  "shield-star": icon_shield_star,
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/sections/openchamber/PermissionDefaultModeField.tsx": {
      "module": "src/ui/permission-default-mode-field.tsx",
      "exports": {
        "PermissionDefaultModeField": "PermissionDefaultModeField"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| PermissionDefaultModeField | `components/sections/openchamber/PermissionDefaultModeField.tsx` → `src/ui/permission-default-mode-field.tsx` | The mode is `useUIStore`'s through the state binding, saved with `updateDesktopSettings` (shared). A tooltip's sentence and its inline link are a wrapping row of a text and the link (React: one inline run with a space). The selected mode's icon color is a theme class (`text-status-success`, `text-status-info`) for React's `var(--…)` style. The routing, policy, managed-by and classifier values arrive as props (see registration.md). |
```

## Lifted props

- `safetyAvailable?: boolean`: `stores/useRoutingStore` `selectSafetyNetAvailable`. Absent: false.
- `classifierProviderName?: string | null`: `components/sections/classification/classifierSources` `useClassifierSourceName(useRoutingStore(classifier.effective))`. Absent: none.
- `allowedPermissionModes?: readonly PermissionMode[] | null` and `permissionModeForced?: boolean`: `stores/useEnterprisePolicyStore` (`permissionModes`, `permissionDefaultMode !== null`). Absent: no policy.
- `managedByText?: string`: `hooks/useManagedByText`.
- `openClassificationProviders?: () => void`: `classifierSources`' `openClassificationProviders`.
- `selectAgent?: (agentName) => void`: `stores/useAgentsStore` `setSelectedAgent`.

## Needs from other units

- `settings-section`: `SettingsFieldRow` (`settingsItem`, `label`, `description`, `info` element, children, plus `testID`) and `SettingsChipGroup` with option `tooltip` elements and `disabled`.
- `jev-access-note`: `SettingsInlineLink` (`onClick`, text children).

## React fixture

The mode, routing and policy are global stores in React, so every state shows the same configuration (ask, safety net unavailable, no policy); the states differ in width and direction.
