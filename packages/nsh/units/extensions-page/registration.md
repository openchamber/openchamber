# extensions-page registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ExtensionsPageFixture } from "./fixtures/extensions-page";
```

```tsx
  ["extensions-page", ExtensionsPageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ExtensionsPageFixture } from "./extensions-page";
```

```ts
  ["extensions-page", ExtensionsPageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/extensions/ExtensionsPage.tsx": {
      "module": "src/ui/extensions-page.tsx",
      "exports": {
        "ExtensionsPage": "ExtensionsPage"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "pause",
  "pencil",
  "shield-check",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_pause from "./pause.svg";
import icon_pencil from "./pencil.svg";
import icon_shield_check from "./shield-check.svg";
```

```ts
  "pause": icon_pause,
  "pencil": icon_pencil,
  "shield-check": icon_shield_check,
```

## packages/nsh/DOCUMENTATION.md

```md
| Extensions page | `sections/extensions/ExtensionsPage.tsx` | `src/ui/extensions-page.tsx`: the catalog from `useGuestsStore` (cards with status, update and source, unreadable cards, empty, failed, unsupported), Browse, update all, check for updates (and once when the catalog is ready), the detail page (enable or disable, remove, approval, update, OpenCode plugin banner, source, version, location, service failure output, configuration, folders, permissions, socket overrides), the add dialog (path or URL, folder and ZIP pickers, git identity, install folders, drop), approval and reinstall dialogs, toasts | ZIP upload from a browser `File` (`uploadGuestZip`, the hidden `<input type="file">`): NSH installs a dropped or picked ZIP by its path, and a drop that is not a local path says a folder needs a ZIP as React does off the desktop; `title` tooltips; `data-settings-item` anchors; the card grid's container queries are a measured wrap (1, 2, 3 columns at 36 and 48 rem); the enterprise rule and the info are one description text (NSH's `DialogDescription` takes a string) |
```

## Lifted props

- `loadGuestCatalog?` stands for `lib/guests/load-catalog`. Absent, nothing is reloaded.
- `guestInstall?` stands for `lib/guests/install` (`installGuest`, `setGuestEnabled`, `uninstallGuest`). Absent, those actions do nothing.
- `guestUpdates?` stands for `lib/guests/updates` (`checkGuestUpdates`, `updateGuest`). Absent, no update checks or updates.
- `guestService?` stands for `lib/guests/service` (`loadGuestServiceFailure`, `setGuestServiceSocketPath`). Absent, no service failure is shown and socket saves fail.
- `guestNeedsApproval?` stands for `lib/guests/capabilities`. Absent, `!isGuestApproved(guest.capabilities)` from `@openchamber/sdk`, the same rule.
- `closeGuestTabsById?` stands for `lib/guests/tabs`.
- `openCodePluginNotice?` stands for `lib/guests/opencode-plugin`. Absent, no plugin banner.
- `approveExtension?` stands for `components/sections/extensions/approveExtension`. Absent, approving does nothing.
- `installRequest?: { pending, take }` stands for `lib/guests/install-request` (`useGuestInstallRequestStore`).
- `gitIdentities?` stands for `lib/gitApi` (`getGitIdentities`, `getGlobalGitIdentity`). Absent, the identity load counts as failed.
- `enterpriseMode?` stands for `stores/useEnterprisePolicyStore` (`useEnterpriseMode`).
- `authenticatedAsset?` stands for `lib/runtime-url` (`getRuntimeUrlResolver().authenticatedAsset`).
- `isMobileSurface?` stands for `lib/runtimeSurface` (`isMobileSurfaceRuntime`).
- `openExternalUrl?` stands for `lib/url`. Absent, NSH's `openUrl`.
- `desktopFiles?` stands for `lib/desktop` (`canRequestNativeDirectoryAccess`, `requestDirectoryAccess`, `requestFileAccess`). Absent, no native pickers.
- `installFolders?` stands for `components/sections/extensions/useInstallFolders` (its return value). Absent, an empty folder field and no folders sent.

## Needs from other units

- `settings-page-layout`: `SettingsPageLayout` (`title`, `titleLeading`, `titleAccessory`, `headerEnd`, `namedBySidebar`, `testID`, children).
- `settings-cards`: `SettingsCard` (`icon`, `title`, `badges`, `footer`, `muted`, `onOpen`, `actionsLabel`, `actions`, `testID`), `SettingsAddCard` (`label`, `hint`, `onClick`, `settingsItem`, `testID`), `SettingsBackButton` (`label`, `onClick`, `testID`), `SettingsCardPill`, `SettingsCardChip`, `SettingsCardAction`, `SettingsCardTone`.
- `settings-section`: `SettingsSection` (`title`, `contentClass`, `testID`), `SettingsFieldRow` (`label`, `alignEnd`, `controlClass`), `SETTINGS_HELPER_CLASS`, `SETTINGS_ICON_BUTTON_CLASS`.
- `extension-folders-field`: `ExtensionFoldersSection` (`guest`, `busy`), `ExtensionInstallFolders` (the folder field props and `disabled`).
- `extension-provider-permissions`, `guest-approval-dialog`, `open-code-plugin-banner`, `guest-rail-icon` with React's props; `git-header`: `IdentityDropdown` (`activeProfile`, `identities`, `onSelect`, `isApplying`, `iconOnly`).
