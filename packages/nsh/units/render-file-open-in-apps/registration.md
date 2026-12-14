# render-file-open-in-apps registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RenderFileOpenInAppsFixture } from "./fixtures/render-file-open-in-apps";
  ["render-file-open-in-apps", RenderFileOpenInAppsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RenderFileOpenInAppsFixture } from "./render-file-open-in-apps";
  ["render-file-open-in-apps", RenderFileOpenInAppsFixture],
```

## packages/nsh/src/ui/icons/names.json

Every icon `lib/openInApps.ts` names that the base lacked (`finder` and the `app-*` icons), so any detected app draws its icon.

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

## packages/nsh/src/ui/icons/index.ts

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

## packages/nsh/ui-units.json

The codemod said "cannot" (a render helper), so it wrote no entry; this is the entry by hand.

```json
    "components/views/files/view/renderFileOpenInApps.tsx": {
      "module": "src/ui/render-file-open-in-apps.tsx",
      "exports": {
        "renderFileOpenInApps": "renderFileOpenInApps"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| renderFileOpenInApps | `components/views/files/view/renderFileOpenInApps.tsx` → `src/ui/render-file-open-in-apps.tsx` | A render helper, written by hand: it returns `{ openInAppMenuItems }` for a `DropdownMenu`, as React's. The landed `DropdownMenuItem` takes `onSelect` and `class` where React's takes `onClick` and `className`. `externalActions` and `tabs` are typed by what the helper reads (React picks them from `useFileExternalActions` and `useFileTabs`). An app whose icon NSH lacks draws no icon. The argument takes an optional `testID` for the items (`-default`, `-separator`, `-app-<id>`, `-refresh`). |
```

## Lifted props

- `openDesktopPath?: (path) => Promise<boolean>` in the argument: `lib/desktop` `openDesktopPath`. Absent: it resolves `false`, as React's `openDesktopPath` does outside the desktop app, so "Open in default app" shows the "operation failed" toast.

## Needs from other units

- `dropdown-menu`: `DropdownMenuItem` with React's `onClick` and `className` names.

## Interactions

Every menu starts closed; `interactions.json` opens every state's menu by its trigger, moves the highlight with ArrowDown in the full one and closes it with Escape.
