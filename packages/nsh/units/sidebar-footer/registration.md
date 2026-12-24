## packages/nsh/harness/Harness.tsx

```tsx
import { SidebarFooterFixture } from "./fixtures/sidebar-footer";
  ["sidebar-footer", SidebarFooterFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SidebarFooterFixture } from "./sidebar-footer";
  ["sidebar-footer", SidebarFooterFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/shell/SidebarFooter.tsx": {
      "module": "src/ui/sidebar-footer.tsx",
      "exports": {
        "SidebarFooter": "SidebarFooter"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "download",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_download from "./download.svg";
  "download": icon_download,
```

## packages/nsh/DOCUMENTATION.md

```md
| Sidebar footer | `components/session/sidebar/shell/SidebarFooter.tsx` | `src/ui/sidebar-footer.tsx` | The caller supplies remote-desktop state and the formatted Settings shortcut. Form submission has no native counterpart. The native tooltip does not take pointer focus, so hovering the bubble cannot keep it open. There are no colocated React tests. |
```

## Lifted props

- `isDesktopRemote` is the result of `@/hooks/useDesktopRemoteHostActive`. The default is `false`, so the download button says “Update”. A remote desktop connection changes it to “Update app”.
- `settingsShortcut` is the result of `formatShortcutForDisplay(getEffectiveShortcutCombo("open_settings", shortcutOverrides), "")` from `@/lib/shortcuts`. `shortcutOverrides` comes from `@/stores/useUIStore`, which is admitted, but the formatter and resolver are not. Omit the prop for the platform's default Mod+comma hint. Pass `""` for an explicitly unassigned shortcut.
- `desktopInstanceMenuProps` forwards the caller's inputs to the separate `DesktopInstanceMenu` port. The footer sets the trigger's `className`.

## Keyboard focus

React lays the keyboard focus fill over the hover fill. In NSH the hover fill replaces a focus background, so under the pointer the button takes `FOCUS_FILL`, a layer of its own.

## Needs from other units

- `desktop-instance-menu` owns the trigger, menu and host switching. For the footer fixture, the child needs a way to draw its local desktop trigger via `isDesktopApp: true` and to put `testID` on the trigger itself. The desktop fixture uses this seam; the other fixtures pass `isDesktopApp: false` as on the web.
