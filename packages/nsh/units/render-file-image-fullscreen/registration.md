# render-file-image-fullscreen registration

### packages/nsh/harness/Harness.tsx

```ts
import { RenderFileImageFullscreenFixture } from "./fixtures/render-file-image-fullscreen";
  ["render-file-image-fullscreen", RenderFileImageFullscreenFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { RenderFileImageFullscreenFixture } from "./render-file-image-fullscreen";
  ["render-file-image-fullscreen", RenderFileImageFullscreenFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/files/view/renderFileImageFullscreen.tsx": {
      "module": "src/ui/render-file-image-fullscreen.tsx",
      "exports": {
        "renderFileImageFullscreen": "renderFileImageFullscreen"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "fullscreen",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_fullscreen from "./fullscreen.svg";
  "fullscreen": icon_fullscreen,
```

### packages/nsh/DOCUMENTATION.md

```md
| render-file-image-fullscreen | `components/views/files/view/renderFileImageFullscreen.tsx` | `src/ui/render-file-image-fullscreen.tsx` | Fills the window with a modal named for the current file. The ready branch uses the image preview with fullscreen controls. The empty selection, error, and loading branches keep the fullscreen bar and Exit. The dialog traps focus and returns it to the docked control on close. |
```

## Lifted props

- `artifacts`, `fileDocument`, `imageFullscreen.open`, `imageFullscreen.setOpen`, `tabs`: same results as React's hooks. `renderImageArtifact` receives the selected file and the original fullscreen chrome, and `renderFileErrorState` receives the selected file on error.
- `imageFullscreen.dockedToggle`: resolves the current docked toggle `ViewRef`, replacing React's `finalFocus` query. When absent, the native dialog handles restoring previous focus.
- `barClass`: the caller's header inset class. The default retains React's 56-point height and 12-point inline insets. The modal reads the native left and right safe-area insets.
- `closeTabShortcut`: the app's current Close Tab shortcut. It closes the fullscreen layer while it is open; the default is Mod+W. The native dialog also closes on Escape independently of that shortcut.

## Needs from other units

- `image-artifact`: `ImageFullscreenButton` with `active`, `toggle`, and `testID`. The ready artifact handles its own zoom, navigation, and retry, while the fallback bar only has Exit fullscreen.
- In both fixtures, the selected state comes from the fixture parameter, so each open dialog is the sole focus trap. The exit button's role, name, keyboard activation, and gesture are inherited from `ImageFullscreenButton`.
