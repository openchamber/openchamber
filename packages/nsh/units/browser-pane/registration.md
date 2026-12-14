# browser-pane registration

### packages/nsh/harness/Harness.tsx

```tsx
import { BrowserPaneFixture } from "./fixtures/browser-pane";
  ["browser-pane", BrowserPaneFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { BrowserPaneFixture } from "./browser-pane";
  ["browser-pane", BrowserPaneFixture],
```

### packages/nsh/ui-units.json

```json
    "components/browser/BrowserPane.tsx": {
      "module": "src/ui/browser-pane.tsx",
      "exports": {
        "BrowserPane": "BrowserPane"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

The address mark's icon, drawn by the toolbar.

```json
  "instance",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `src/ui/icons/instance.svg` is committed.

```ts
import icon_instance from "./instance.svg";
  "instance": icon_instance,
```

### packages/nsh/DOCUMENTATION.md

```md
| Browser pane | `browser/BrowserPane.tsx` | `src/ui/browser-pane.tsx`: the Chromium-host pane on NSH's `WebView`: the toolbar (address, suggestions from history, back, forward, reload or stop, open outside, zoom by page zoom, device bar toggle), the device bar with the fitted and scaled viewport, the empty state, the wait for a dev server, the load failure, the loading bar, the auth prompt; the address follows the page, the tab remembers it (`setContextPanelTabTargetPath`) | The iframe fallback (a native app always has a web view); the agent's page control (`registerBrowserController`, page driver, uploads, console capture, quiet waits, open-tab requests, focus guard, drawn checks), annotation and its voice, partitions per space or agent, space preview preparation, dev tunnel resolution, clearing site data, devtools and color scheme emulation are the host's: lifted props or not ported; the reload shortcut belongs to the toolbar |
```

## Lifted props

- `normalizeUrl` (`normalizeBrowserUrl`, `lib/browser/url.ts`; absent: the trimmed text), `resolveUrl` (`resolveBrowsableUrl`, `lib/browser/devTunnel.ts`; absent: the URL itself), `toDisplayUrl` (`devTunnel.toDisplayUrl`; absent: the URL).
- `history`, `onRecordVisit`, `onForgetSuggestion` stand for `useBrowserHistoryStore` (`selectBrowserHistory`, `recordVisit`, `forget`); suggestions come from the admitted `suggestFromHistory`.
- `addressMark` or `addressMarkOf(address)` (`useSpaceMarkLabel` with `spaceIdOfLocation`; the function form follows the address as React's `addressMarkOf` does), `canOpenExternal` (`opensPreviewOutsideTheApp`; absent: true), `onOpenExternal` (`openExternalUrl`, `lib/url.ts`).
- `isAnnotating`, `onAnnotate` stand for the annotation session (`lib/browser/annotationSession`, `useAnnotationAttach`, `useAnnotationVoice*`, `AnnotationDictation`).
- `waitingForServer` stands for `useDevServerWait`; `isTunnelUnavailable(error)` tells a `DevTunnelUnavailableError` from `resolveUrl`, which shows `renderTunnelFailed(url)` (React's `BrowserTunnelFailed`, no unit) as React's `tunnelFailedUrl` state does; an outside `tunnelFailedUrl` shows it too. A start address whose resolve fails otherwise loads as typed.
- `emptyState` carries `BrowserEmptyState`'s data props (dev server discovery, grouping, hidden ports, space hints) to the empty state.
- `onHardReload` stands for `reloadIgnoringCache`; absent, hard reload and Shift+Mod+R reload. Mod+R reloads, as React's pane `onKeyDown` does.
- `onClearBrowsingData`, `onOpenDevTools`, `onColorSchemeChange` stand for the Electron webview's session and debugger calls.

## Needs from other units

- `browser-toolbar`, `browser-device-bar`, `browser-empty-state`, `browser-auth-prompt` with React's props; `BrowserAuthPrompt` stays without requests: React's `useBrowserAuthRequests` listens to the Electron webview and desktop IPC, and NSH's `WebView` reports no HTTP auth challenge. Its parts are `<testID>-toolbar`, `-empty`, `-auth`.
