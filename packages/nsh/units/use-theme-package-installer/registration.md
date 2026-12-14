# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ThemePackageInstallerFixture } from "./fixtures/use-theme-package-installer";
import { themePackageInstallerStates } from "../src/ui/use-theme-package-installer.states";
  ...themePackageInstallerStates.map(({ id }) => [id, ThemePackageInstallerFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ThemePackageInstallerFixture } from "./use-theme-package-installer";
import { themePackageInstallerStates } from "../../../src/ui/use-theme-package-installer.states";
  ...themePackageInstallerStates.map(({ id }) => [id, ThemePackageInstallerFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/useThemePackageInstaller.tsx": {
      "module": "src/ui/use-theme-package-installer.tsx",
      "exports": {},
      "values": {
        "ThemePackageInstaller": "ThemePackageInstaller",
        "useThemePackageInstaller": {
          "name": "useThemePackageInstaller",
          "setup": "useThemePackageInstaller()"
        }
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Theme package installer | `sections/openchamber/useThemePackageInstaller.tsx` | `src/ui/use-theme-package-installer.tsx`: link and replacement prompts, serialized inspection and install, runtime check, success and failure toasts | The host supplies package transport, custom theme application, and the deep-link queue. The shared NSH dialog does not localize its close button; the shared error toast includes Copy. No colocated React tests. |
```

## Lifted props

| Hook option | React module it stands for | When omitted |
|---|---|---|
| `inspectThemePackage` | `@/lib/theme/themePackage` | Installation reports the localized save error. No transport is called. |
| `importTheme` | `@/contexts/useThemeSystem` | Installation reports the same save error. The hook does not claim that a theme was applied. |
| `pendingLink` | `@/lib/theme/themeInstallRequest` | There is no link prompt. Supply the stable queue head object as a reactive property. Each head mounts its own prompt so a native dismissal cannot leave the next link closed. |
| `takePendingLink` | `@/lib/theme/themeInstallRequest` | No link can be installed. The host consumes the queue head for every dismissal and returns the URL only if its runtime is still current. |

Adapters may reject with an `Error` carrying the React import error's `code`. The hook translates recognized codes and uses the save error for other failures. NSH's runtime generation and the shared `themeSchema` still guard the commit.

## Needs from other units

- `button` has no `autoFocus`; the shared dialog focuses its first control, Cancel.
- `dialog/dialog` hardcodes the close button label in English. The built-in button needs the localized label and an automation ID to exercise it in both replay lanes.
- `toast` cannot send an error without adding a Copy action. React uses raw Sonner for this error, so the Copy action is absent there.

The dialogs use native overlays, so each state mounts separately by its state ID. Use the state's `width` and `height` for its viewport, including the 390 pt narrow case.
