# managed-ssh-credentials registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ManagedSshCredentialsFixture } from "./fixtures/managed-ssh-credentials";
```

```tsx
  ["managed-ssh-credentials", ManagedSshCredentialsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ManagedSshCredentialsFixture } from "./managed-ssh-credentials";
```

```ts
  ["managed-ssh-credentials", ManagedSshCredentialsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/ManagedSshCredentials.tsx": {
      "module": "src/ui/managed-ssh-credentials.tsx",
      "exports": {
        "ManagedSshCredentials": "ManagedSshCredentials"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Managed SSH credentials | `sections/openchamber/ManagedSshCredentials.tsx` | `src/ui/managed-ssh-credentials.tsx`: the saved keys read on mount (and again when `git` changes), the passphrase, the key picker, Show keys after a failed read, discovery, the fingerprint confirmation that unlocks Add key, the status line (an alert for errors, a polite live region otherwise), the reset and cleared selection when the runtime endpoint is about to change, late replies dropped by generation and runtime key | The passphrase field is not masked and has no `maxLength` (the landed `Input` has neither; the value is clamped to 1024 characters instead); the picker is the landed option-based `Select` (no `SelectContent`/`SelectItem`/`SelectValue`: credentials become options titled as React's `SelectValue` and items); `title` on the status line is a tooltip; `min-h-[1lh]` is the helper line's 18 pt. The React tests' runtime-switch cases (passphrase and selection cleared, a late reply dropped after the endpoint changes) and the late read after unmount need a fixture that switches the runtime endpoint or unmounts mid-request and are not carried over; the rest are in `tests/ui/managed-ssh-credentials.test.tsx`. The status line has no `status` role (NSH has none); it is a polite live region |
```

## Lifted props

- `git?: Pick<GitAPI, "managedSshCredentials">` stands for `hooks/useRuntimeAPIs` (`useRuntimeAPIs().git`). Absent, the editor has no managed SSH API: controls are off and the status says host setup is needed, as React does when `git.managedSshCredentials` is missing.

## Needs from other units

- `input` (`src/ui/input/input.tsx`): a password mode (React's `type="password"`) and `maxLength`. Until then the passphrase shows in clear text and is clamped in the unit.
- `select` (`src/ui/select.tsx`): React's composable exports (`SelectTrigger`, `SelectValue`, `SelectContent`, `SelectItem`); the unit uses the option-based `Select` as it is.
- `settings-section`: `SettingsStackedField` (`label`, `info`, `children`, `testID`), `SettingsCheckboxRow` (`checked`, `onChange`, `label`, `ariaLabel`, `disabled`, `class`, `testID`; role button with `pressed`) and `SETTINGS_HELPER_CLASS` with React's props.
