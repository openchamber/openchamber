# titlebar-left-controls registration

### packages/nsh/src/ui/icons/names.json

```json
  "menu-2",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_menu_2 from "./menu-2.svg";
  "menu-2": icon_menu_2,
```

### packages/nsh/harness/Harness.tsx

```tsx
import { TitlebarLeftControlsFixture } from "./fixtures/titlebar-left-controls";
  ["titlebar-left-controls", TitlebarLeftControlsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { TitlebarLeftControlsFixture } from "./titlebar-left-controls";
  ["titlebar-left-controls", TitlebarLeftControlsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/layout/TitlebarLeftControls.tsx": {
      "module": "src/ui/titlebar-left-controls.tsx",
      "exports": {
        "TitlebarLeftControls": "TitlebarLeftControls"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Titlebar left controls | `layout/TitlebarLeftControls.tsx` | `src/ui/titlebar-left-controls.tsx`: the sidebar toggle (pressed while open, its shortcut in the tooltip), New session while session tabs are off, and with frameless chrome the window controls on the inline-start side and the app menu button; the cluster's width reported as it lays out | `app-region-no-drag` (no drag regions in NSH's view tree), the CSS variables of the header height, start inset and the open sidebar's width (`--oc-header-height`, `--oc-titlebar-start-inset`, `--oc-left-sidebar-width`): the header's 48 pt and 12 pt start padding are written as their defaults; while the sidebar is open the controls are capped to `leftSidebarWidth` (the variable's value), else to the parent's width as React's `100%` fallback. The frameless chrome and the session tabs setting come from page-wide state in React (the Electron bridge, `sessionTabsEnabled`), so the frameless frame and the hidden New session are proven by the behavior test only |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `windowControls?: { usesFramelessChrome, side }` | `useDesktopWindowControlsLayout()` (`hooks/useDesktopWindowControlsLayout`) | Framed chrome: no window controls, no app menu button |
| `toggleSidebarShortcut?: string` | `formatShortcutForDisplay(getEffectiveShortcutCombo('toggle_sidebar', shortcutOverrides))` (`lib/shortcuts`) | `""` |
| `newSessionShortcut?: string` | `formatShortcutForDisplay(getEffectiveShortcutCombo('new_chat', shortcutOverrides), '')` (`lib/shortcuts`) | `""` |
| `onOpenAppMenu?: (point) => void` | `invokeDesktop('desktop_show_app_menu', { x, y, locale })` (`lib/desktop`) | Nothing opens |
| `onWidthChange?: (width) => void` | `publishTitlebarControlsWidth(width)` (`components/layout/titlebarControlsWidth`) | Not reported |
| `leftSidebarWidth?: number` | the `--oc-left-sidebar-width` CSS variable the sidebar writes (`maxWidth` while the sidebar is open) | The parent's full width, React's `100%` fallback |

## Needs from other units

- windows-window-controls: `WindowsWindowControls({ visible, position })`.

## Fixture limits

The React stand mounts no `Header`, so nothing publishes `--oc-header-height` and the controls take the stylesheet's 56 px. The native stand passes the same 56 px as `height`. In the app both sides take the header's own height, 40 px in a browser; the component's 48 px default stands for React's `3rem` fallback.
