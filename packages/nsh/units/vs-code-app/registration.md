# VS Code app registration

## packages/nsh/harness/Harness.tsx

```tsx
import { VSCodeAppFixture, vsCodeAppFixtures } from "./fixtures/vs-code-app";
  ["vs-code-app", VSCodeAppFixture],
  ...vsCodeAppFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { VSCodeAppFixture, vsCodeAppFixtures } from "./vs-code-app";
  ["vs-code-app", VSCodeAppFixture],
  ...vsCodeAppFixtures,
```

## packages/nsh/ui-units.json

```json
    "apps/VSCodeApp.tsx": {
      "module": "src/ui/vs-code-app.tsx",
      "exports": {
        "VSCodeApp": "VSCodeApp"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| VS Code app | `apps/VSCodeApp.tsx` | `src/ui/vs-code-app.tsx`: chat or windowed Settings, global dialogs, Settings bridge and error expiry | The extension host supplies bootstrap and runtime lifecycle bindings. |
```

## Lifted props

- `panelType` and `currentDirectory` are the results of VS Code bootstrap and the directory store. Chat and the empty directory are the defaults. The Settings panel passes the empty directory to sync, even with an active workspace.
- `screenWidth` is the result of `useDeviceInfo().screenWidth`; it defaults to the NSH window width. Below 550 px the windowed Settings switches to its mobile view. `settingsReady` can keep the Settings content empty while loading; it defaults to true because the NSH unit is bundled.
- `mountRuntime` owns the runtime provider and the native equivalents of the font, visibility beacon, window title, root scroll lock, router, global polling, enterprise policy and chat-width effects. It receives the current APIs and whether global polling is enabled. Hooks that set DOM attributes have no NSH equivalent. Do not mount two owners of the same runtime side effect.
- `mountChatListeners` owns the Settings-navigation bridge and trust-review listener, plus subscribing to host surface attention and marking the current session viewed. It mounts only in chat. Forward navigation failures to the supplied error handler.
- `mountSettingsShortcuts` owns Settings keyboard handling in the separate window. `refreshSourceControl` owns the source-control provider refresh and the forced authentication refresh. `renderSync` is the host's sync boundary, sharing the native runtime and the selected directory.
- The runtime registry, session error and Settings open state use admitted stores. The app sends `openchamber.settingsReady`, `openchamber.closeSettings` and `openchamber.internal.openSession` through the supplied extension API. Settings navigation listeners are removed when the panel unmounts.

## Dependencies and controls

`settings-view` owns Settings rendering, its Close button and its keyboard and focus behavior. `vs-code-layout` owns chat controls. The global trust, question, app-link, snippet and update components remain mounted in either panel. Native tooltips already use the default 300 ms delay; there is no provider-level 150 ms skip interval.

The fixtures mount the real two panels and exercise the Settings-close store transition and the shared session opener. The lifecycle and command error assertions check the runtime payload and the visible toast.
