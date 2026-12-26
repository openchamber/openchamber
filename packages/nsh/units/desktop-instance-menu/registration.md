# desktop-instance-menu registration

## packages/nsh/harness/Harness.tsx

```
import { DesktopInstanceMenuFixture } from "./fixtures/desktop-instance-menu";
  ["desktop-instance-menu", DesktopInstanceMenuFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { DesktopInstanceMenuFixture } from "./desktop-instance-menu";
  ["desktop-instance-menu", DesktopInstanceMenuFixture],
```

## packages/nsh/ui-units.json

```json
    "components/desktop/DesktopInstanceMenu.tsx": {
      "module": "src/ui/desktop-instance-menu.tsx",
      "exports": {
        "DesktopInstanceMenu": "DesktopInstanceMenu"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Desktop instance menu | `desktop/DesktopInstanceMenu.tsx` | `src/ui/desktop-instance-menu.tsx` on the ported dropdown menu, tooltip, update dialog and `desktop-host-switcher`: only in the desktop shell; the trigger names the current instance (refreshed on open and on a runtime switch); a remote instance checks for its update after 3 s and hourly, shows the status and opens the update dialog; the toggle shortcut opens the menu (and the sidebar) or closes it | The desktop shell check, the current host (`lib/desktopHosts`, `lib/desktopCurrentHost`, with `redactSensitiveUrl`), the update check (`runtimeFetch` + `parseUpdateCheckResponse`) and the shortcut (`useKeybinds`, `lib/shortcuts`) are lifted props. The hourly check does not skip a hidden window (`document.visibilityState`). `max-h-[75vh] overflow-y-auto` on the popup is not ported. The landed `UpdateDialog` takes a message function, so it is drawn only when `updateMessage` is given. Fixture note: the React fixture sets the Electron global's `runtime` so `isDesktopShell()` holds; it cannot reach a remote instance |
```

## Lifted props

- `isDesktopShell?: boolean` — `isDesktopShell()` (`lib/desktop`). Absent: nothing is drawn.
- `resolveCurrentInstance?: () => Promise<{ label, isLocal }>` — `isDesktopLocalOriginActive`, `desktopHostsGet`, `withLocalDesktopHost`, `resolveCurrentDesktopHost`, `redactSensitiveUrl`. Absent: Local.
- `checkRemoteUpdate?: () => Promise<UpdateInfo>` — the `/api/openchamber/update-check` read with `parseUpdateCheckResponse` (`stores/useUpdateStore`). Absent: no check.
- `toggleShortcutLabel?: string` — `formatShortcutForDisplay(getEffectiveShortcutCombo("toggle_services_menu", ...))`. Absent: an empty label in the tooltip. The menu registers `toggle_services_menu` in `shortcutRegistry` itself, as React's `useKeybinds` does.
- `updateMessage?: UpdateMessage` — the message function the landed `UpdateDialog` takes. Absent: no update dialog.

## Needs from other units

- `desktop-host-switcher` (not written yet): `DesktopHostSwitcherDialog` (`embedded`, `open`, `onOpenChange`, `onHostSwitched`).
- `update-dialog` (landed): it takes `t: UpdateMessage` instead of NSH's `t()`; a unit cannot pass NSH's typed `t` to it without a key check.
