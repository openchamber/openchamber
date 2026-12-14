# Browser screen

NSH keeps the Browser tab blank on desktop, web and mobile. The app checks
the source-level release gate before mounting the desktop/web panel or the
mobile drawer's preview content. A restored URL or a positive mobile frame
probe cannot start a view, resolve a tunnel or fall back to another engine.
Each target needs its own isolation evidence before this gate can allow it.

`BrowserPanel({ directory, tabId?, testID? })` mounts the `BrowserPane` unit for one browser tab of the context panel, as React's `components/layout/ContextSurfacePanes.tsx` does.

- The tab comes from `useUIStore.contextPanelByDirectory` under `normalizeContextPanelDirectoryKey(directory)`: the tab `tabId` names, or without it the browser zone's active tab (`zoneOfMode`, `resolveZoneActiveTab`) when that tab is a browser tab. No browser tab renders nothing. A tab in the detached panel ignores the main chat's cover state.
- `visible` is the tab being the zone's active tab while the zone is shown (`isZoneShown`, and on the bottom zone not covered by the chat, `useRightSlotStore.chatCovered`); `panelOpen` is the zone being shown.
- The pane remounts when the tab changes or, as React's key does, when an agent's tab moves to or from its own login profile (`ownerSessionId`, `usesUserLogins`, `agentBrowserSharesLogins`). The pane reads `targetPath` once at mount and writes the page address back with `setContextPanelTabTargetPath`.
- `siteDirectory` is the tab's directory. React substitutes a ready draft space's directory (`useDraftRemoteTarget`), which reads modules that are not admitted.
- Open in browser follows React's `openExternalUrl` (`lib/url.ts`): only an http(s) address, normalized by the URL parser (`lib/externalUrlSafety`), goes to NSH's `openUrl`.

The pane gets React's data from the same modules React's `BrowserPane` and `BrowserEmptyState` read (`browser-data.tsx`):

- Addresses: `normalizeBrowserUrl` (`lib/browser/url`), `resolveBrowsableUrl` and `toDisplayUrl` (`lib/browser/devTunnel`). `resolveBrowserAddress` refuses a local address that only a remote runtime or a space can reach (`isRemoteWebLoopbackUrl`) when no tunnel rewrote it: NSH is neither the Electron desktop nor Capacitor on desktop, so the shared resolver hands it back unchanged, and loading it would open this computer's port, which React's fallback pane blocks too. A refused or failed address shows `BrowserTunnelFailed` (title and hint, no hub hint, no retry), drawn here because it has no unit; for an address this browser cannot tunnel it draws React's unreachable-address title and hint instead.
- History: `useBrowserHistoryStore` (`selectBrowserHistory`, `recordVisit`, `forget`) for the address suggestions.
- The address mark: a space's loopback address carries the instance mark with React's `useSpaceMarkLabel` text, read from `useSpacesStore`.
- Open in browser is enabled as `opensPreviewOutsideTheApp` says.
- The empty state's dev servers: `fetchDevServers`, `mergeDevServerCandidates`, `placeDevServerCandidates`, `groupDevServersByFolder` (`lib/browser/devServers`) with the projects (`useProjectsStore`), worktrees (`useSessionUIStore.availableWorktreesByProject`) and project action previews (`useTerminalStore`, `runningProjectActionPreviewUrls`); hidden ports through `lib/browser/hiddenDevServers`; remote-only and preview hints from `lib/browser/devTunnel`; a stopped space from `useSpacesStore`. `mobileSurface` stays the unit's own phone check: `isMobileSurfaceRuntime` reads the hosted web surface.

On the desktop (`desktop-page.ts`, with the engine drafts): the page renders its `dataPartition` and registers with the desktop shell by id, so the shell's `desktop_browser_*` commands reach it; the shell's HTTP sign-in requests for this page fill the pane's sign-in prompt and its answer goes back through `desktop_browser_auth_respond`; tabs the page opens become panel tabs (or the session's agent tab); clearing cookies or cache (macOS only, where partitions exist) and the device bar's color scheme go through the shell. Off macOS a tab with a profile of its own opens incognito.

The empty state reads announced dev servers from `lib/browser/announcedServers` through `useHook`. When Auto-discover finds several URLs, the project actions runner publishes the choices there for its execution folder.

Still unset: `waitingForServer` (`hooks/useDevServerWait`, a React hook over the Electron webview's status), the annotation session, devtools and a cache-ignoring hard reload (NSH's `WebViewRef` has no such calls; hard reload reloads).

## Unadmitted modules used

- `lib/browser/url` (`normalizeBrowserUrl`, `browserUrlLabel`, `isLoopbackUrl`)
- `lib/browser/devTunnel` (`resolveBrowsableUrl`, `toDisplayUrl`, `opensPreviewOutsideTheApp`, `DevTunnelUnavailableError`, `isRemoteWebLoopbackUrl`, `tunnelsInThisBrowser`, `isPreviewUnreachableFromHere`)
- `stores/useBrowserHistoryStore`
- `lib/browser/devServers`, `lib/browser/announcedServers`, `lib/browser/hiddenDevServers`
- `lib/locations/location` (`spaceIdOfLocation`, `nodeIdOfLocation`)
- `lib/spaces/spaces-store` (`isStoppedSpaceEntry`)
