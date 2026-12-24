# Settings window

## packages/nsh/harness/Harness.tsx

```tsx
import { SettingsWindowFixture, settingsWindowVariants } from "./fixtures/settings-window";
  ["settings-window", SettingsWindowFixture],
  ...settingsWindowVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SettingsWindowFixture, settingsWindowVariants } from "./settings-window";
  ["settings-window", SettingsWindowFixture],
  ...settingsWindowVariants,
```

## packages/nsh/ui-units.json

```json
    "components/views/SettingsWindow.tsx": {
      "module": "src/ui/settings-window.tsx",
      "exports": { "SettingsWindow": "SettingsWindow" }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Settings window | `components/views/SettingsWindow.tsx` | `src/ui/settings-window.tsx`: modal settings window, backdrop and close behavior | The owner supplies any one-shot overlay location and the covering close target. |
```

## Lifted props

- `registerCloseTarget` is the native owner's `registerCloseTabTarget` adapter. The unit registers priority 1 and the mounted popup. Without a registry the window binds Cmd/Ctrl+W while open.
- `renderInOverlay` and `onOverlayClosed` replace the `useSettingsOverlayContainer` DOM portal target. Native dialogs open over their root; the owner chooses the root and releases the special placement after the exit.
- `floatingMenuOpen` replaces the DOM query for open select and dropdown popups. It prevents backdrop, Escape and Cmd/Ctrl+W dismissal while a menu owns input. The explicit Settings close action keeps React's direct callback.
- A dialog drawn inside the window finds it through `DialogRootContext`, as Base UI's nested dialogs do, and darkens the popup while open.
- `focusSettingsSearch` replaces the DOM search for `[data-settings-search]`. `SettingsView` needs to expose its search input's ref for the owner to focus that control; until then native dialog focus takes the first control.

## Native dialog

The generic native dialog provides focus containment and restoration, backdrop press handling, and a fade. The React popup's 0.98 scale and 150 ms duration are not exposed by the native dialog.

## React tests

`SettingsWindow.test.tsx` maps to assertions for the covering priority, nonempty registration area, the exact `false` close value, registration cleanup and absence before the first open, and clearing the overlay before the next open.

## Test host

The `question` parameter lets Cmd+J open a dialog that is not a child of Settings, as the app does for shared project commands. Escape must close that dialog first.
