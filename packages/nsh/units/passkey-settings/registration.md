# Passkey settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PasskeySettingsFixture } from "./fixtures/passkey-settings";
  ["passkey-settings", PasskeySettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PasskeySettingsFixture } from "./passkey-settings";
  ["passkey-settings", PasskeySettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/PasskeySettings.tsx": {
      "module": "src/ui/passkey-settings.tsx",
      "exports": {
        "PasskeySettings": "PasskeySettings"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "pencil",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_pencil from "./pencil.svg";
  "pencil": icon_pencil,
```

## packages/nsh/DOCUMENTATION.md

```md
| Passkey settings | `packages/ui/src/components/sections/openchamber/PasskeySettings.tsx` | `src/ui/passkey-settings.tsx` | Passkey requests, WebAuthn and reloading after sign-out come from the host. Browser `title` hints use native tooltips. There are no React tests for this module. |
```

## Lifted props

- `passkeySettings` takes a model from `createPasskeySettings(runtime)`. `runtime.supportState` supplies the result of `getPasskeySupportState()` from `@/lib/passkeys`. Without a model, NSH shows the same password requirement and empty list as React in an unsupported environment.
- `runtime.fetchPasskeyStatus`, `fetchStoredPasskeys`, `registerCurrentDevicePasskey`, `renameStoredPasskey`, `revokeStoredPasskey` and `resetAllAuth` supply the operations from `@/lib/passkeys`. The registration operation receives an `AbortSignal` in place of `cancelPasskeyCeremony` and returns `"canceled"` for `isPasskeyCeremonyAbort`. `runtime.reloadAfterAuthReset` replaces `window.location.reload`.

React's Settings page enables the section on web, including hosted mobile. Electron, VS Code and Capacitor leave it hidden. The NSH unit can render with or without a passkey host. The fixture uses Ukrainian in both renderers and an RTL frame with Arabic device text. The secure-context fixture includes React's HTTP fallback. React cannot reach the support-reason paragraph because it skips fetching status in an insecure context.

## Controls

| Name | Role | Activation and focus | When disabled |
|---|---|---|---|
| Add passkey / Cancel passkey setup | Button | Click, Enter or Space. The same control stays mounted and changes its label. | Loading or signing out. |
| Sign out everywhere / Signing out… | Button | Click, Enter or Space. Success reloads the current host; failure leaves the section open. | Loading, setting up a passkey or signing out. |
| Rename | Button | Click, Enter or Space focuses the inline textbox. | While any rename is saving. |
| Rename | Textbox | Blur or Enter submits; Tab moves focus to the next control and submits. Escape discards the draft and removes the field. | While saving the name. |
| Delete / Removing… | Button | Click, Enter or Space; the row goes away after a successful refresh. | While removing that passkey. |

## Needs from other units

- `settings-section`: `SettingsSection` accepts a heading node as `title`. `SettingsFieldRow` accepts a node as `label`, `alignEnd={false}` and the `controlClassName` setting used by the passkey rows.
- `input`: the shared wrapper does not forward `maxLength` or put `testID` on the native field. The model caps the stored draft to 120 UTF-16 code units and the tests type into the field inside the wrapper. Native editing supplies the textbox role; the headless accessibility dump currently exposes only the input's name and disabled state.
