# chooser-screen registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ChooserScreenFixture } from "./fixtures/chooser-screen";
```

```tsx
  ["chooser-screen", ChooserScreenFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChooserScreenFixture } from "./chooser-screen";
```

```ts
  ["chooser-screen", ChooserScreenFixture],
```

## packages/nsh/ui-units.json

```json
    "components/onboarding/ChooserScreen.tsx": {
      "module": "src/ui/chooser-screen.tsx",
      "exports": {
        "ChooserScreen": "ChooserScreen"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No new icons: `arrow-down-s`, `check`, `external-link` and `file-copy` are registered.

## packages/nsh/DOCUMENTATION.md

```md
| Chooser screen | `onboarding/ChooserScreen.tsx` | `src/ui/chooser-screen.tsx`: the welcome header; on the desktop app the Local Install / Connect Remote tabs and the remote form; the local setup (Windows steps on Windows, the install command with its syntax colors and copy, "copied" for 2 s, the watching dot blinking each second, Check now, polling every 2.5 s while the local tab shows, the custom binary path with Browse and Apply or the administrator's pinned path, the trouble hints, the installation guide link) | `isDesktopShell`, `requestFileAccess`, `restartDesktopApp` (`lib/desktop`), the desktop hosts file (`lib/desktopHosts`), the `/health` and `/api/config/reload` requests (`lib/runtime-fetch`) and the enterprise policy store are not shared: lifted props. The platform comes from NSH's `platform.os` (React reads the user agent), `platform` overrides it. The window drag on the background (`app-region-drag`, `startDesktopWindowDrag`) is not ported: NSH's desktop window moves by its own title area. `<details>` is a pressed summary with its expanded state; the list markers are texts in a gutter; `text-balance` has no counterpart |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `isDesktopApp?: boolean` | `isDesktopShell()` of `@/lib/desktop` |
| `platform?: OnboardingPlatform` | the user agent read of the React component; absent is NSH's `platform.os` |
| `checkCliAvailability?: () => Promise<boolean>` | `runtimeFetch('/health')` of `@/lib/runtime-fetch` with `openCodeRunning` or `isOpenCodeReady`; absent is never available |
| `reloadConfig?: () => Promise<void>` | `runtimeFetch('/api/config/reload', { method: 'POST' })` |
| `desktopHostsGet?`, `desktopHostsSet?` | `desktopHostsGet`, `desktopHostsSet` of `@/lib/desktopHosts` |
| `requestFileAccess?: () => Promise<{ success, path? }>` | `requestFileAccess` of `@/lib/desktop` |
| `restartDesktopApp?: () => Promise<boolean>` | `restartDesktopApp` of `@/lib/desktop` |
| `pinnedBinary?: string \| null` | `useEnterprisePolicyStore.opencodeBinary` of `@/stores/useEnterprisePolicyStore` |

## Needs from other units

- `remote-connection-form`: `RemoteConnectionForm` with React's `onBack`, `showBackButton`, `showInstancePicker`, `onSwitchToLocal`.

## Fixture notes

The React fixture runs as a web page (`isDesktopShell()` is false, the enterprise policy store has no pinned path), and the user agent gives the machine's platform, so the states are the web layout on the machine's platform; the tabs, the remote form, the pinned path and the Windows steps are reachable in NSH by props and covered by no React state. Both fixtures answer `/health` as not running; NSH's `chooser-narrow` answers running to test continuing.

## Fix pass

- Every state now names its platform and whether it runs in the desktop app, and both fixtures draw it: NSH through the `platform` and `isDesktopApp` props, React by setting the user agent and `window.__OPENCHAMBER_ELECTRON__` in an effect placed just before each `ChooserScreen` (React runs it before that screen's own mount effects read them), then clearing both after the last state. The earlier note that the tabs, the remote form and the Windows steps had no React state no longer holds.
- New states: `chooser-windows` (WSL steps, npm command, Windows hint and guide), `chooser-linux` (Linux placeholder), `chooser-desktop` (Local Install / Connect Remote tabs), `chooser-desktop-no-local` (the remote form without tabs). The remote view carries the test id `<state>-remote`.
- The administrator's pinned path is global in React (`useEnterprisePolicyStore`), so it is not a compared state; the NSH test opens the fixture with the `pinned` host parameter.
- interactions.json: the remote tab and back, the advanced section on desktop and Linux, the Windows hints, copy, hover on Check now, Return on the advanced summary.
- Behavior test: the Windows branch (steps, copied npm command, hint, guide), placeholders per platform, the tabs' roles and selection and the remote form, the remote form without a local server, Browse filling the trimmed picked path and Apply recording the local choice then restarting, the pinned path, Check now's label and enabled state.
- No React tests exist for this module.
