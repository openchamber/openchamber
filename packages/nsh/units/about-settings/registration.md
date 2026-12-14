# about-settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AboutSettingsFixture } from "./fixtures/about-settings";
```

```tsx
  ["about-settings", AboutSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AboutSettingsFixture } from "./about-settings";
```

```ts
  ["about-settings", AboutSettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/AboutSettings.tsx": {
      "module": "src/ui/about-settings.tsx",
      "exports": {
        "AboutSettings": "AboutSettings"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "clipboard",
  "download",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_clipboard from "./clipboard.svg";
import icon_download from "./download.svg";
```

```ts
  "clipboard": icon_clipboard,
  "download": icon_download,
```

## packages/nsh/DOCUMENTATION.md

```md
| AboutSettings | `components/sections/openchamber/AboutSettings.tsx` | `src/ui/about-settings.tsx`: About versions and links, update channels, OpenCode upgrade and reload, main and remote update dialogs, manual notices and release notes | Runtime and settings services come from the host. Native clipboard and external links take optional adapters. The hero and update actions follow React's mobile or desktop placement. Canary dates use NSH's locale formatter. |
```

## Lifted props

- `isMobile`, `nativePlatform`, `isDesktopRemote` carry device info, Capacitor and desktop connection state.
- `openChamberVersion`, `desktopAppVersion`, `nativeAppVersion` carry the system info and native version lookups.
- `update`, `connectedServerUpdate` carry the update store and independently checked server. `dialog`, `remoteDialog` carry the runtime, update progress, idle install state and update commands.
- `updateChannel` and `saveUpdateChannel` carry the desktop or npm channel read and write.
- `openCode` carries upgrade status and phase from the OpenCode service. `reload` performs the configuration reload and status refresh.
- `onOpenExternal`, `onCopyCommand` wrap native external links and clipboard when the host owns them.

## Needs from other units

- `InstanceServiceUrls`, `DesktopAutoUpdateRow`, `AboutReleaseNotes` and `AboutUpdateBanners` retain their React contracts. Settings rows and chips need their styled control props.

## Fixtures

No adjacent React `AboutSettings*.test.tsx` files. React and NSH fixtures share the update scenarios, with real React update store, runtime fetch responses and platform bridge inputs. Native package metadata for the app version and release-note response content are not exercised by these fixtures.
