# OpenInAppButton registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { OpenInAppButtonFixture } from "./fixtures/open-in-app-button";
  ["open-in-app-button", OpenInAppButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { OpenInAppButtonFixture } from "./open-in-app-button";
  ["open-in-app-button", OpenInAppButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/desktop/OpenInAppButton.tsx": {
      "module": "src/ui/open-in-app-button.tsx",
      "exports": {
        "OpenInAppButton": "OpenInAppButton"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "app-android-studio",
  "app-antigravity",
  "app-cursor",
  "app-eclipse",
  "app-ghostty",
  "app-intellij",
  "app-iterm2",
  "app-kiro",
  "app-phpstorm",
  "app-pycharm",
  "app-rider",
  "app-rustrover",
  "app-sublime-text",
  "app-trae",
  "app-visual-studio",
  "app-vscode",
  "app-vscodium",
  "app-webstorm",
  "app-windsurf",
  "app-xcode",
  "app-zed",
  "finder",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_app_android_studio from "./app-android-studio.svg";
import icon_app_antigravity from "./app-antigravity.svg";
import icon_app_cursor from "./app-cursor.svg";
import icon_app_eclipse from "./app-eclipse.svg";
import icon_app_ghostty from "./app-ghostty.svg";
import icon_app_intellij from "./app-intellij.svg";
import icon_app_iterm2 from "./app-iterm2.svg";
import icon_app_kiro from "./app-kiro.svg";
import icon_app_phpstorm from "./app-phpstorm.svg";
import icon_app_pycharm from "./app-pycharm.svg";
import icon_app_rider from "./app-rider.svg";
import icon_app_rustrover from "./app-rustrover.svg";
import icon_app_sublime_text from "./app-sublime-text.svg";
import icon_app_trae from "./app-trae.svg";
import icon_app_visual_studio from "./app-visual-studio.svg";
import icon_app_vscode from "./app-vscode.svg";
import icon_app_vscodium from "./app-vscodium.svg";
import icon_app_webstorm from "./app-webstorm.svg";
import icon_app_windsurf from "./app-windsurf.svg";
import icon_app_xcode from "./app-xcode.svg";
import icon_app_zed from "./app-zed.svg";
import icon_finder from "./finder.svg";
  "app-android-studio": icon_app_android_studio,
  "app-antigravity": icon_app_antigravity,
  "app-cursor": icon_app_cursor,
  "app-eclipse": icon_app_eclipse,
  "app-ghostty": icon_app_ghostty,
  "app-intellij": icon_app_intellij,
  "app-iterm2": icon_app_iterm2,
  "app-kiro": icon_app_kiro,
  "app-phpstorm": icon_app_phpstorm,
  "app-pycharm": icon_app_pycharm,
  "app-rider": icon_app_rider,
  "app-rustrover": icon_app_rustrover,
  "app-sublime-text": icon_app_sublime_text,
  "app-trae": icon_app_trae,
  "app-visual-studio": icon_app_visual_studio,
  "app-vscode": icon_app_vscode,
  "app-vscodium": icon_app_vscodium,
  "app-webstorm": icon_app_webstorm,
  "app-windsurf": icon_app_windsurf,
  "app-xcode": icon_app_xcode,
  "app-zed": icon_app_zed,
  "finder": icon_finder,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Open in app button | `packages/ui/src/components/desktop/OpenInAppButton.tsx` | `src/ui/open-in-app-button.tsx` | The NSH host supplies app discovery, saved selection, project location and launch callbacks. Native menus and tooltips supply platform placement; the landed context menu adds a focus stop and owns the touch long press. There are no co-located React tests. |
```

## Lifted props

| Props | React source and native default |
|---|---|
| `isDesktopLocal`, `openDesktopProjectInApp`, `openDesktopPath` | `lib/desktop.ts`. Hidden outside a supported host. Missing launch callbacks make no system call. |
| `isDesktopSsh`, `openDesktopProjectInAppOverSsh` | `lib/desktopSsh.ts`. SSH is off by default. With SSH enabled and no launch callback, the launcher reports the unsupported result. The host captures and validates the window's current runtime when handling a launch. |
| `foreignDisk` | `lib/locations/traits.ts`. The caller supplies the location trait for its directory. A foreign disk hides the button in either desktop mode. |
| `availableApps`, `selectedAppId`, `isCacheStale`, `isScanning`, `initialize`, `loadInstalledApps`, `selectApp` | `stores/useOpenInAppsStore.ts`. The initial list contains the platform's file browser and Terminal; the default app wins when there is no saved selection. Refresh and scanning are off until the host reports them; omitted actions do nothing. App discovery, cache retries and settings persistence stay with the host. |
| `defaultAppId`, `sshAppIds` | `lib/openInApps.ts`. Defaults to `finder`; SSH offers VS Code, VS Code Insiders and Zed, subject to the host's installed-app list. |
| `copyTextToClipboard` | `lib/clipboard.ts`. Defaults to the native clipboard, with a success notification only if it confirms the write. |

`menuOpen` and `onMenuOpenChange` allow controlled menus; otherwise the menu starts closed and manages its own state. Scanning uses the landed native waiting clock.

## Fixtures

The default gallery has the regular, narrow, RTL, missing-directory and foreign-disk frames. It uses the stale app list and French strings. Other cases use a single state at a time because the React runtime and installed-app store are window-wide. Pass the corresponding state ID as NSH `host.params.state` or as the React fixture page's `state` query parameter or hash. The React fixture supplies the original store, desktop bridge and clipboard and tags the actual portaled controls. Both fixtures reserve room below the trigger for popup captures.

## Needs from other units

- `context-menu`: let a focusable pressable child be the sole trigger focus stop. The current wrapper is an extra Tab stop.
- `context-menu` and `tooltip`: coordinate touch holds on a nested trigger. NSH gives the long press to the native context menu; React's tooltip also has its own touch and pen long-press handling.
- `tooltip`: show the hint on keyboard focus in macOS windows. NSH's tooltip follows only the pointer there.
