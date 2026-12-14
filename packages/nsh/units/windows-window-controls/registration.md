# Windows window controls registration

Classic states use `windows-window-controls`. Traffic-light states use `windows-window-controls-traffic` in both harnesses, since both implementations share a single style preference across the window. The traffic fixture uses Arabic labels and includes both LTR and RTL frames. Capture both fixture IDs in light and dark; start the traffic hover interaction on the traffic fixture.

## Lifted props

| Prop | React source | Default when omitted |
|---|---|---|
| `isMaximized` | `@/lib/desktop` (`desktop_get_current_window_state` and the toggle result) and `openchamber:window-maximized-changed` | `false`. The host passes its current state and subsequent changes. |
| `onActivate` | `@/lib/desktop` (`desktop_close_current_window`, `desktop_minimize_current_window`, `desktop_toggle_current_window_maximized`) | No action without a host handler, as with React without a desktop bridge. `maximize` requests a toggle in both window states. |
| `windowControlsOrder` | `@/lib/desktop` (`getDesktopWindowControlsOrder`) | Close, minimize, maximize on the left; minimize, maximize, close on the right. |

`desktopWindowControlsStyle` still comes from the admitted `@/stores/useUIStore`. React has no disabled-button state. With `visible={false}`, it mounts no controls.

## Needs from other units

None.

## packages/nsh/harness/Harness.tsx

```tsx
import { WindowsWindowControlsFixture, WindowsWindowControlsTrafficFixture } from "./fixtures/windows-window-controls";
  ["windows-window-controls", WindowsWindowControlsFixture],
  ["windows-window-controls-traffic", WindowsWindowControlsTrafficFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WindowsWindowControlsFixture, WindowsWindowControlsTrafficFixture } from "./windows-window-controls";
  ["windows-window-controls", WindowsWindowControlsFixture],
  ["windows-window-controls-traffic", WindowsWindowControlsTrafficFixture],
```

## packages/nsh/ui-units.json

```json
    "components/desktop/WindowsWindowControls.tsx": {
      "module": "src/ui/windows-window-controls.tsx",
      "exports": {
        "WindowsWindowControls": "WindowsWindowControls"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "checkbox-blank",
  "fullscreen-exit",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_checkbox_blank from "./checkbox-blank.svg";
import icon_fullscreen_exit from "./fullscreen-exit.svg";
  "checkbox-blank": icon_checkbox_blank,
  "fullscreen-exit": icon_fullscreen_exit,
```

## packages/nsh/DOCUMENTATION.md

```md
| Windows window controls | `packages/ui/src/components/desktop/WindowsWindowControls.tsx` | `src/ui/windows-window-controls.tsx`: classic and traffic-light controls, physical order in RTL, and translated button labels | The window host owns maximize state and the three window actions. NSH's window-drag flag replaces Electron's drag-region CSS, and an NSH hover hint replaces the browser title popup. There is no adjacent React component test; the window-order assertions from `lib/desktopWindowControls.test.ts` carry over. |
```

## packages/nsh/theme/derived.json

```json
    "window-control-traffic-close": "#ff5f57",
    "window-control-traffic-minimize": "#febc2e",
    "window-control-traffic-maximize": "#28c940",
    "window-control-traffic-edge": "rgba(0, 0, 0, 0.28)",
    "window-control-traffic-glyph": "rgba(0, 0, 0, 0.7)",
```

## packages/nsh/theme/themes/openchamber.theme.json

The same five values appear in both `cssVars.light` and `cssVars.dark`. Regenerate all theme families from `theme/derived.json` in the batch with `node theme/codegen.mjs` from `packages/nsh`; it requires Chromium.

```json
      "window-control-traffic-close": "#ff5f57ff",
      "window-control-traffic-minimize": "#febc2eff",
      "window-control-traffic-maximize": "#28c940ff",
      "window-control-traffic-edge": "#00000047",
      "window-control-traffic-glyph": "#000000b3",
      "window-control-traffic-close": "#ff5f57ff",
      "window-control-traffic-minimize": "#febc2eff",
      "window-control-traffic-maximize": "#28c940ff",
      "window-control-traffic-edge": "#00000047",
      "window-control-traffic-glyph": "#000000b3",
```
