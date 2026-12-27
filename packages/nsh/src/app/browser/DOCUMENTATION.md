# Browser screen

The Browser tab works in the web build and stays blank on desktop, Android and
iOS. The app checks the release gate (`lib/browser/preview-availability.ts`)
before mounting the panel or the mobile drawer's preview. On a gated target a
restored URL or a positive mobile frame probe cannot start a view, resolve a
tunnel or fall back to another engine. Each target needs its own isolation
evidence before the gate can allow it (`ISOLATION-AUDIT.md`).

## The web pane

`FrameBrowserPane` (`frame-pane.tsx`) is React's `IframeBrowser`: its own list of visited addresses, no view into the page. The panel and the phone's Browser tab share it; the phone passes `showHome` and a Back handler.

- A page is shown only by `PageFrame` (`src/host/page-frame.tsx`), an `<iframe>` in the app's document with React's sandbox. Do not use NSH's `WebView` for it: that one also allows dialogs, downloads and popups that leave the sandbox. `frameSandbox` refuses any address that is not http(s).
- `referrerpolicy="same-origin"` is set on the frame. React gets the same from a header of the OpenChamber server, which a web build served elsewhere lacks.
- A page opened at the app's own address loses `allow-same-origin`, which React leaves on. With it the page could remove its own sandbox and reach the app. The sandbox is chosen from the address given to the frame, so another site's page that redirects to the app's address keeps the token, as in React.
- A local address of another computer goes through the shared resolver and is never loaded directly when that fails.
- Moving an iframe in the document loads its page again, so a live tab stays in the panel card, hidden, when another tab, folder or panel is shown and when the panel is closed (`keepsBody`). `live-tabs.ts` picks the live tabs by React's rules (`lib/browser/liveTabs`), and a tab a session opens loads in the background.

A machine's request to open a page arrives on `/api/openchamber/sessions/ID/tool-events`. The web build's stream bridge carries only file downloads, so `host/fetch.ts` gives this stream to the page's own `fetch`.

## The native pane

`BrowserPanel({ directory, tabId?, testID? })` mounts the `BrowserPane` unit for one browser tab of the context panel, as React's `components/layout/ContextSurfacePanes.tsx` does.

- The tab comes from `useUIStore.contextPanelByDirectory` under `normalizeContextPanelDirectoryKey(directory)`: the tab `tabId` names, or without it the browser zone's active tab (`zoneOfMode`, `resolveZoneActiveTab`) when that tab is a browser tab. No browser tab renders nothing. A tab in the detached panel ignores the main chat's cover state.
- `visible` is the tab being the zone's active tab while the zone is shown (`isZoneShown`, and on the bottom zone not covered by the chat, `useRightSlotStore.chatCovered`); `panelOpen` is the zone being shown.
- The pane remounts when the tab changes or, as React's key does, when an agent's tab moves to or from its own login profile (`ownerSessionId`, `usesUserLogins`, `agentBrowserSharesLogins`). The pane reads `targetPath` once at mount and writes the page address back with `setContextPanelTabTargetPath`.
- `siteDirectory` is the tab's directory. React substitutes a ready draft space's directory (`useDraftRemoteTarget`), which reads modules that are not admitted.
- Open in browser follows React's `openExternalUrl` (`lib/url.ts`): only an http(s) address, normalized by the URL parser (`lib/externalUrlSafety`), goes to NSH's `openUrl`.

The pane gets React's data from the same modules React's `BrowserPane` and `BrowserEmptyState` read (`browser-data.tsx`):

- Addresses: `normalizeBrowserUrl` (`lib/browser/url`), `resolveBrowsableUrl` and `toDisplayUrl` (`lib/browser/devTunnel`). `resolveBrowserAddress` refuses a local address that only a remote runtime or a space can reach (`isRemoteWebLoopbackUrl`) when no tunnel rewrote it: NSH is neither the Electron desktop nor Capacitor on desktop, so the shared resolver hands it back unchanged, and loading it would open this computer's port, which React's fallback pane blocks too. A refused or failed address shows `BrowserTunnelFailed` (title and hint; the web pane adds the hub's name and Retry), drawn here because it has no unit; for an address this browser cannot tunnel it draws React's unreachable-address title and hint instead.
- History: `useBrowserHistoryStore` (`selectBrowserHistory`, `recordVisit`, `forget`) for the address suggestions.
- The address mark: a space's loopback address carries the instance mark with React's `useSpaceMarkLabel` text, read from `useSpacesStore`.
- Open in browser is enabled as `opensPreviewOutsideTheApp` says.
- The empty state's dev servers: `fetchDevServers`, `mergeDevServerCandidates`, `placeDevServerCandidates`, `groupDevServersByFolder` (`lib/browser/devServers`) with the projects (`useProjectsStore`), worktrees (`useSessionUIStore.availableWorktreesByProject`) and project action previews (`useTerminalStore`, `runningProjectActionPreviewUrls`); hidden ports through `lib/browser/hiddenDevServers`; remote-only and preview hints from `lib/browser/devTunnel`; a stopped space from `useSpacesStore`. `mobileSurface` stays the unit's own phone check: `isMobileSurfaceRuntime` reads the hosted web surface.

On the desktop (`desktop-page.ts`, with the engine drafts): the page renders its `dataPartition` and registers with the desktop shell by id, so the shell's `desktop_browser_*` commands reach it; the shell's HTTP sign-in requests for this page fill the pane's sign-in prompt and its answer goes back through `desktop_browser_auth_respond`; tabs the page opens become panel tabs (or the session's agent tab); clearing cookies or cache (macOS only, where partitions exist) and the device bar's color scheme go through the shell. Off macOS a tab with a profile of its own opens incognito.

The empty state reads announced dev servers from `lib/browser/announcedServers` through `useHook`. When Auto-discover finds several URLs, the project actions runner publishes the choices there for its execution folder.

Page scripts (`evaluateInPage`), the reload past the cache and the inspector go through `BrowserNative`, which runs scripts in a content world the page cannot see. `page-annotation.ts` runs React's annotation session there and draws the marks on a capture of the page. `useDevServerWait` gets the page's state from the pane's `onStatus`; the engine's error codes become Chromium's in `pageFailureOf`.

Agents do not open or drive the panel on macOS: nothing registers `registerBrowserController`, and `browserOpensForAgents` keeps the opener on web.

## Unadmitted modules used

- `lib/browser/url` (`normalizeBrowserUrl`, `browserUrlLabel`, `isLoopbackUrl`)
- `lib/browser/devTunnel` (`resolveBrowsableUrl`, `toDisplayUrl`, `opensPreviewOutsideTheApp`, `DevTunnelUnavailableError`, `isRemoteWebLoopbackUrl`, `tunnelsInThisBrowser`, `isPreviewUnreachableFromHere`)
- `stores/useBrowserHistoryStore`
- `lib/browser/devServers`, `lib/browser/announcedServers`, `lib/browser/hiddenDevServers`
- `lib/locations/location` (`spaceIdOfLocation`, `nodeIdOfLocation`)
- `lib/spaces/spaces-store` (`isStoppedSpaceEntry`)
