# Desktop shell

## Ownership

Electron owns native windows, privileged IPC, desktop host credentials, browser-panel sessions, SSH and tunnel lifecycle, the in-process server's startup and shutdown, and staging the target-architecture OpenCode server ([../web/opencode-server/DOCUMENTATION.md](../web/opencode-server/DOCUMENTATION.md)), which the in-process server starts. Shared UI and runtime selection belong to `packages/ui`; the server and relay tunnel client belong to `packages/web`. Build and release constraints live in [scripts/DOCUMENTATION.md](scripts/DOCUMENTATION.md). Commands and platform setup live in [README.md](README.md).

## Invariants

### Startup and storage

- `entry.mjs` and `early-startup.mjs` stay small enough to paint the splash before importing the main process and server graph. Electron delays `ready` until the entry graph finishes evaluating. Both bundles share one runtime instance of `early-startup.mjs`, including its window handoff and startup clock.
- Splash readiness has a deadline. A renderer that never becomes ready cannot prevent backend startup. Closing the early window records quit intent so main cannot recreate it during adoption.
- Splash load rejection is harmless when backend resolution navigates the window to the application before the splash finishes loading.
- One launch resolves startup once. Window requests and buffered launch events wait for that resolution because a second server initialization can replace process-global listener state even when binding fails. Port selection precedes server initialization for the same reason. Serverless background launches probe again when a window eventually opens.
- Main-process lifecycle logs carry the PID for correlation with OS exit records. Quit signals, second-instance activation, controlled exit and uncaught exceptions have distinct entries. A hard kill cannot run an in-process exit handler.
- The managed OpenCode registry key uses the effective Electron profile and the stable installation path. AppImage runs use the image path because the executable mount changes on every launch.
- Reading the environment never blocks the main thread: the window stays responsive while it runs, and a read that times out only leaves its part of PATH out. On Windows it starts after the window shows, because starting its two processes before would delay the window by about 40 ms.
- The login-shell environment resolves before the backend is imported or shell-provided flags are read. Finder launches have a minimal PATH. Concurrent callers share the probe, including failure and fallback, so a missing shell is attempted once. Probe output is parsed only after its final marker because shell startup banners can corrupt the first environment entry. Each attempt ends within its deadline, including when a background job from a startup file keeps the shell's output open.
- Desktop-injected server variables are set before importing the server and recorded through `assignInjectedEnv`, so terminal and agent shells can exclude them from startup services. The backend takes the desktop's snapshot and reads none of its own.
- Main and SSH settings mutations share `settings-writer.mjs`. It holds the server's `settings.json.lock` during the read, mutation and atomic replacement. Main's queue preserves submission order and stays usable after a rejection. Only a missing file counts as empty: other read failures are retried for a few seconds and then reject the write, preserving settings the shell does not own, including the project list (#7454). Display reads may fall back to defaults because they write nothing. Saving the local server port and splash colours only logs a failure; a damaged settings file cannot stop the app from opening. Existing directory permissions and ACLs survive.
- The saved machines a window can switch to (direct, relay and SSH, with their tokens, request headers and SSH settings) live in the machines registry, `<dataDir>/nodes`, read through `desktop-machines.mjs` and `@openchamber/web/server/lib/nodes/windows.js`; `settings.json` keeps only `desktopDefaultHostId`, `desktopInitialHostChoiceCompleted` and the local token. At start, before the local server, `desktopHosts` and `desktopSshInstances` from `settings.json` are imported once and never written again, so an older build after a downgrade still finds its list. Every write of the list asks the local server to link the machines that have no hub half yet (`nodes/DOCUMENTATION.md`, *Saved windows and linking*). The hub reaches an SSH machine through the shell's own forward: `desktopSshForward` (embedded server) or `sshForward.open` (server service) answers the local port of a forward that is already up and never connects an instance itself. Dropping the last window of a machine that has a hub half asks the local server to remove the machine, so removal anywhere removes both halves.
- Theme intent takes precedence over the last resolved variant. System mode continues following the OS. Desktop-scoped preferences override base preferences, which override legacy settings. Stored splash colours are validated again when read because they enter a trusted page's CSS, including values persisted before validation existed.
- Splash defaults match the web loading page. On macOS the splash document paints its own opaque background over the native effect. Other opaque windows use the opening theme's background for the native frame too. Persisted nested splash colours retain the legacy flat-key fallback.
- The backend's working directory represents a workspace. Using Electron userData makes managed OpenCode appear to have an empty, separate workspace.
- Compile-cache failure cannot prevent startup. Cache pruning is confined to the known userData cache root and proceeds only when Node's active directory is its direct child. The cache environment never leaks into user tools. Cache flushing runs off the startup path because it writes synchronously.

### Windows and navigation

#### Why Acrylic is separate from transparent windows

Windows 11 22H2 (build 22621) introduced the system backdrop material.
Only windows created with that material get the preload capability to clear
their workspace. DWM owns the effect; Electron's `transparent` option and
the Linux theme alpha path must stay off on Windows. Linux windows with a blur
helper reuse this styling (*Why Linux glass needs a helper and a restart*).

Each window keeps its own Acrylic material and toggles it only when the
device's window transparency setting changes. Restore the transparent
background color after turning the material back on: Electron otherwise
paints an opaque canvas over the blur. The chat card stays opaque and the
transcript scroll layer keeps its own fill (`.oc-acrylic .oc-chat-frame .chat-scroll`).
Check the actual desktop over a patterned background when measuring:
`capturePage` alone cannot show whether DWM is still drawing Acrylic.

#### Why single-window Acrylic and not two backdrop windows

An earlier version put two `BaseWindow`s, Acrylic and an opaque rectangle,
behind the focused chat to cut DWM blending while the transcript scrolls.
Rebuilding them flashed wrong frames. Restacking them could fail silently
next to a window of an elevated process. Acrylic first shown during the
maximize or restore animation stayed solid grey, and waiting for the
animation to end still left a wrong backdrop now and then. Keeping the
layers without these defects would need a native addon.

The saving was small. On Intel Iris Xe with RTX 2050 (1920x1080, 75 Hz)
the layers showed no gain, and on an Intel UHD laptop (1920x1200, 60 Hz)
a single window cost up to 3 points more of `dwm.exe` 3D GPU time during
scrolling, with no dropped frames on either.

Windows draws a window's Acrylic as a flat colour while another window has
focus. This is the intended look. Setting the material again on blur keeps
it live, but in testing the blur then showed an outdated background.

#### Why macOS appearance belongs to each window

Only the splash may override Electron's process theme. Restore `system`
when the UI takes over: changing `nativeTheme.themeSource` for a second
instance also changes `prefers-color-scheme` in every system-following
window. Set the AppKit appearance on the owner and its backdrop together,
including panels created later. Only the main window saves splash colours.

#### Why the macOS backdrop uses one shared panel

WindowServer still blurs the entire window behind an opaque chat, even with
a cutout mask. Put strip-sized effect views in a single non-interactive
child panel with the owner's frame and level. AppKit samples one continuous
backdrop across those views while leaving the card interiors uncovered.
The isolated preload reports only settled, opaque card bounds. Main checks the
top frame, origin, viewport and zoom before computing disjoint strips. A stale
layout, a transition, fullscreen or an unavailable addon uses Electron's
full-window effect. AppKit moves the panel with its owner. It must never
take focus, appear in the window menu, or outlive its owner.

Keep that panel attached until the owner closes. An empty layout clears
the effect views while Electron covers the transition. Recreating or
reordering the panel on theme and sidebar changes makes window switchers
discover it as a new window. Resize it to the owner's current frame before
installing the next set of strips.

When enabling transparency after an opaque launch, match the backing
alpha of an Electron window created with vibrancy (0.001). Changing the
renderer background alone leaves an opaque NSWindow between the UI and
the child panel. Compare the composited sidebar after a live toggle with
a launch with transparency already on. `capturePage` reports the same
renderer pixels even when the panel is completely hidden.

Separate panels leave visible seams at the sidebar and rail even when each
has the owner's frame. Overlapping their blur regions darkens the overlap on
light desktops. Verify with a display crop of the composited window over
contrasting stripes at several positions and over solid white. Capturing
individual windows or filtering the capture by application can replace the
desktop with a flat tint and hide the defect.

The preload observes card sizes, slot visibility and the end of opacity
transitions. A detached center card can fade in without resizing. Never
observe the whole workspace subtree: scrolling, streaming and terminal output
do not change the backdrop. Every dropped layout makes main blur the whole
window and then rebuild the strips, so the preload drops one only when card
bounds changed. A new root class (an open menu or dialog adds one), a new element
around the cards and an observer's first report re-measure and send nothing
while the bounds stay the same. Compute gaps in native points and round opaque
bounds inward, leaving the top and bottom corner radii over live blur.

#### Window lifecycle

- Main and mini-chat windows run sandboxed with context isolation and Node integration disabled; their preload (`preload.cjs`) is CommonJS because a sandboxed preload cannot be an ES module, and it may require only what a sandboxed preload gets (`contextBridge`, `ipcRenderer`, `webUtils` and the reduced `process`: `argv`, `platform`, `arch`). An unsandboxed preload boots a whole Node environment in the window (module loader, `fs`, `net`, streams): measured on the 5,652-session stand, sandboxing it took 3.6 MB off the idle V8 heap, about 15 MB off the window's footprint and about 2 M characters of script text (three alternating pairs). Browser-panel pages have a separate sandboxed CommonJS preload that exposes nothing to the page.
- Native macOS control positions follow the titlebar height that main, mini-chat and context panel windows report (`desktop_set_traffic_light_header_height`): the traffic lights keep their base position at 100% and shift down by half the header growth when interface font scaling makes the header taller. A committed navigation returns them to the base position until the new document reports, so a page without a header never keeps the previous page's offset. `macos-titlebar.mjs` owns the macOS version and the button positions without importing Electron, so the early window, main and the height command share one formula. The plain hidden titlebar avoids the extra inset of `hiddenInset`; accepting the first mouse event lets a background window's controls work on the first click.
- Revealing a live window preserves its renderer and navigation. macOS app activation precedes window restore/show/focus so the window can come forward from a backgrounded app. Native visibility events remain necessary when background throttling keeps Chromium's Page Visibility state visible.
- Window runtime state and credentials belong to each window. Additional and mini-chat windows never inherit unrelated startup state. A relay-capable mini chat restores the parent instance's transport, including direct probing and relay fallback.
- Runtime identity reported by the current document wins over a window's creation-time host tag. The tag applies only before the first report; an unresolvable reported key claims no host. Committed navigation away from the app clears the reported identity, because a merely started navigation may still leave the current document in place.
- Session links and notification clicks target one owning-runtime window. Broadcasting navigation changes unrelated windows. Reported live matches take precedence over booting windows. Forwarded notifications use the shell's current host identity and discard nested payload copies that could overwrite that identity during a later normalization pass. A notification that announces one reply carries `messageId` through to the window, whose open-session handler already knows that field from desktop session links, so the click opens the reply rather than the end of the transcript.
- Deep links and the windows they open use `local` for this computer and `host:<id>` for saved machines. A window reporting `host:local` would be looked up among saved machines and missed on every subsequent click. The prefix keeps a saved id from impersonating a URL runtime key. Runtime URL normalization stays aligned with the shared UI. Opaque custom-scheme origins never identify saved HTTP hosts.
- A newly loaded document receives queued session links only once its listener asks for them. Document load alone proves no listener exists; remote documents that never ask use the bounded fallback. Fresh windows receive queued links rather than immediate events.
- Host links open through the host-window route, which supplies runtime state and credentials. A bare Electron window on a host URL cannot authenticate or render desktop chrome correctly. Same-instance session links use the current window; arbitrary app links do not create bare windows.
- Quake bounds are transient and never overwrite normal saved geometry. Toggling Quake hides the current renderer. Close releases it after saving normal bounds, and the registered hotkey can reopen it. Its default Ctrl+backtick coexists with Windows Terminal's Win+backtick. An explicitly unassigned shortcut stays unassigned even when the default would otherwise apply.
- Quake hiding proceeds even when window-state persistence fails, so a storage failure cannot prevent the requested visibility change.
- Global shortcuts require a single representable accelerator and a modifier for ordinary typing keys; function keys are exempt. An unavailable shortcut remains configured but inactive. Reapplying Quake before Mini Chat releases obsolete registrations before attempting new ones. With no renderer alive, Mini Chat first reveals the main window because draft creation belongs to the renderer.
- Native menu actions take one delivery path: preload already fans IPC events into listeners and DOM events. Customizable renderer-owned bindings show hints without registering a duplicate native accelerator. Session navigation menu items have no extra Alt+arrow binding because those keys belong to other views too.
- The macOS Window menu keeps Electron's `windowMenu` role even with a custom submenu, so macOS owns the live window list and selection.
- Native Copy writes to the focused web contents, including guests and undocked DevTools. The extra app copy event requires exact identity with a live app document; DevTools can lack a host. Link-copy handler replacement preserves the dependency's menu item identity and translations, and failures never log clipboard data or raw native errors.
- Linux terminal entries receive a directory through a path field code or a known working-directory option; URI field codes and arbitrary positional arguments cannot safely substitute for those. Inherited cwd covers newly started processes, but single-instance terminals need an explicit directory argument. The generic terminal choice tries the configured default first, while an explicitly chosen app tries its own entry first.
- Terminal discovery inspects forwarded launcher files without executing them. An early nonzero exit advances the launch chain. App matching drops names that normalize to empty strings because every string contains the empty string, and icon lookup prefers hicolor and mid-sized PNGs usable without SVG tooling.
- AppImage launcher integration writes its icon before publishing the desktop entry because GNOME reads the entry immediately. Only app-marked entries are managed; user-hidden entries and third-party integration retain ownership. Installed package entries take precedence over an AppImage user entry, which would otherwise shadow them.
- Hiding during a macOS full-screen transition preserves the latest visibility intent. A queued full-screen exit still completes after an explicit show; restoration waits for that exit. Hide/toggle can restore full screen, while close discards restoration. Early entry remains limited by Electron's lack of a public entry-start signal.
- Minimize remains a normal taskbar or Dock minimize. Only close participates in tray background mode. macOS activation restores the last live surface, including a minimized mini chat, before creating another main window.
- A context panel window (`context-window-controller.mjs`, `packages/ui/src/lib/contextWindow`) is the owner's app page with the owner's runtime. Closing it always closes it: tray, Quake and the macOS last-window hide skip it, and it does not count as a visible main window. The owner gets `openchamber:context-window-closed`; the panel window hides and shows with its owner and closes with it. `desktopContextWindow.owners` lists the owners of open panel windows; a quit leaves it as it is, and so does closing the last main window outside macOS, which quits the app. The first main window of the next run takes that list once to reopen the panel window at its saved bounds.

### Privilege and host boundaries

- The titlebar height is the one command with its own gate (`window-traffic-lights.mjs`). It accepts a bounded number only from the current top frame of the window it moves, and only while that frame shows an app page: local, the window's own runtime address or a saved host. `COMMANDS_SAFE_FOR_REMOTE` would admit any page and any frame that reaches the bridge, so the command stays out of that list. Page and app addresses are compared by scheme and host, because Node gives the packaged `openchamber-ui` scheme an opaque `origin`.
- Main enforces per-command local-sender gates even though the desktop IPC bridge and shell identity are exposed to remote app pages. Remote-safe commands carry only their permitted window and host-switching capabilities. Filesystem, process, dialog, clipboard selection, local runtime identity, and tunnel-listener capabilities stay local-only.
- Main and preload agree on the exact local and development HMR origins. Local home paths reveal usernames and are irrelevant to remote workspaces. A remote host switcher may read the local server's origin, but local credentials and machine information remain behind their separate gates.
- Window runtime values are returned only to an app window's top frame, packaged, served by the local server or loaded from the dev UI server, through checked IPC. On a dev UI page Local has an empty API base and no credentials, because Vite proxies `/auth` and `/api` to it; filling in the server's address would send those requests cross-origin without a login. Scheme requests cannot identify the requesting frame, so shared scheme responses contain no credentials. Relative runtime API requests fail closed because the scheme cannot determine the owning window or host.
- Only windows using the default runtime can inherit its credentials. A resolved null or empty client token means the window has no token, including when Mini Chat opens from it.
- Empty startup headers remain unexposed until resolved: contextBridge globals are read-only and would otherwise block the real headers. Boot outcomes stay writable through the main-world initialization script so later host navigation can refresh them. Safe-start state is read synchronously before application scripts restore a crashing layout, and the splash never consumes it.
- Persisted desktop identity deduplicates re-authentication on remote servers. Remote connections use the ordinary desktop client kind; only this machine's embedded server, including its own LAN interfaces on the listening port, receives desktop-local privileges. Display metadata never determines authorization.
- One install holds one client token per server, shared by all its windows. When a window unlocks and stores the new token (`desktop_hosts_set` with `renewedClientTokenServer` and `renewedClientToken`, `client-token-sharing.mjs`), main sends it to the app's other windows (`openchamber:client-token-renewed`) once for each saved machine that now holds it (`owner`), with that machine's own address. A window on a saved machine adopts only its own machine's token, any other window only when no other machine is saved at that address (`isShared`): two SSH machines can hold one local port in turn. A window can switch servers in the renderer without main knowing, and app windows can already read every saved token. Other hosts writes never share a token, because their list may hold a revoked one. Remote-served pages never receive it.
- Host storage retains both direct and relay transports so renderer-selected direct addresses remain trusted. Relay public keys are checked at storage time; one-time pairing grants are never persisted. Relay-capable windows bootstrap local UI and let the renderer choose transport, because a failed direct leg does not make the relay unreachable. Every direct probe of a paired host, the one at startup included, passes the relay's `serverId`: the saved address may belong to another machine by now, so the token and headers go out only after `/health` confirms that identity.
- A saved machine with a `serverId` gets its login only while it answers at its address (`saved-login-guard.mjs`). Every request of the default session to a saved address passes one hook: page requests, event streams, sockets and main's own Chromium requests. A request that carries a saved token, a URL token, a cookie or a saved gateway header waits for a fresh `/health` without credentials. Requests that arrive during a check share it, and no result outlives its check, so every reconnect asks again. A gateway that hides `/health` gets the saved gateway headers on a second `/health`, never the token. A mismatch or no answer cancels the request and leaves the saved machine as it was. Chromium opens its own connection after the check, so a machine that takes the address in between can still receive that one request; only sending on the checked connection, as `dev-tunnel/client.ts` does, removes that. Machines saved without a `serverId` are not checked.
- A saved SSH UI password follows the same rule for an instance whose machine has a `serverId`. SSH proves the host and the account; it does not prove which server holds the port behind the tunnel, because another server can take that port and SSH forwards to it all the same. So the password leaves twice, each time after its own check: the probe on the remote host reads `/health` in the same script and signs in only when the `serverId` matches, and the sign-in through the tunnel asks `/health` and sends on that same connection (`fetchFromServer` in `dev-tunnel/client.ts`). The later request with the sign-in cookie is checked again. A server that closes the connection after `/health` is dialled once more, which leaves a short gap. A server that answers without a name yet is asked again for a while, so a starting one keeps its login. A mismatch fails the connect with the tunnel's own message and leaves the saved machine as it was. A managed server the app starts itself gets the password in its launch environment before it can be asked: that command runs under the user's account on the host whose key SSH checked.
- Saving another SSH address for an instance (destination, arguments, or the port of an external server) detaches its window from the machine record and drops the token together with the `serverId`; keeping the token would send it unchecked to the new machine. The machine is learned again at the next sign-in. The local port and the nickname are not an address. An attempt that was already connecting to the old address does not save what it learned.
- Connect links require explicit consent before storing credentials or changing the destination of API traffic. Confirmed pairing and relay activation run in the main renderer, which owns the E2EE client. One-time secrets leave their queue only for that renderer and are never logged. Extension-install links likewise require confirmation and an HTTPS repository before fetching.
- `local-file-commands.mjs`: only a window showing this computer may open or reveal a local path or open a file in an app. The page hides these actions for other machines, and main refuses them too, because the path would come from the other machine.
- Opening a project in an editor over SSH takes the SSH instance from the host the calling window reports, and the SSH command from that instance's live tunnel, not the saved one, which takes effect only on the next connect. The request carries the runtime key the page read when the user clicked, only to confirm it: when the window has switched instance or the tunnel has reconnected since, checked again right before the launch, the request is refused instead of opening one instance's path on another. Like the local open commands it stays out of `COMMANDS_SAFE_FOR_REMOTE`, so only app pages reach it.
- Remote pages receive saved-host metadata without any host's tokens or authentication headers. Saved-host update commands accept a host id and obtain credentials and destination from storage, so a caller cannot redirect a token. Host URL path prefixes survive authentication requests.
- Returning a remote-served page to Local reloads the Local UI because local CORS and token ownership do not permit that page to switch in place. That navigation is not awaited by the page it replaces.
- External URL validation in main remains aligned with the shared UI scheme exclusions. `desktop_open_external_url` is local-page-only: preload exposes `openExternal` only on local pages, so a remote-served desktop page cannot launch `mailto:` or app handlers through it. Besides `http:`, `https:` and app schemes outside the exclusion list, it accepts `mailto:` links with only RFC 6068 compose headers, the same check as the shared UI's `isMailtoUrl`. Automatic `setWindowOpenHandler` and `will-navigate` fallbacks (`window-navigation-guards.mjs`) in main and Mini Chat windows open only normalized `http:` and `https:` URLs externally and refuse every other scheme without calling `shell.openExternal`. Main windows route a saved host's session links and the page the host is saved at to that host's window, and local session links to themselves. Any other `http(s)` page at a saved host's address or at a local app origin opens in the browser, from a click and a popup alike. Mini Chat sends every `http(s)` popup and off-origin navigation to the browser. Arbitrary filesystem reads additionally resolve beneath home or temporary directories and reject known credential paths, even for a compromised local renderer.
- Opaque-origin extension and preview frames are untrusted in both main and mini-chat windows. Frame self-navigation can exfiltrate data in a URL despite the frame's CSP, so main refuses it before the request and logs only the host. Preview navigation remains within its grant; only the app's empty direct child qualifies for initial preview or PDF loading. Saved-host app origins include both `url` and `apiUrl` because extension frames can use the latter.
- Copy Image for an image in another process (`context-menu-clipboard.mjs`) acts on a URL that an untrusted page chose. Main reads only base64 `data:` URLs and `http(s)` URLs, the latter through the window's session with `credentials: 'omit'`, and refuses every other scheme. It stops at a 32 MiB body, an area of 8192 by 8192 pixels and a 15 s request, and writes only bytes whose header says PNG or JPEG. A refusal reaches the log as a short reason without the URL and leaves the clipboard as it was. The page never receives the bytes.
- Streaming desktop file saves (`file-download-sink.mjs`) stay local-page-only (`isLocalSender`, omitted from `COMMANDS_SAFE_FOR_REMOTE`). `desktop_file_download_open` takes only a sanitized suggested filename and opens a user-confirmed path from `dialog.showSaveDialog` into a short exclusive sibling `.openchamber-dl-<id>.part` file, never a renderer-chosen path. `write`, `finish`, and `abort` require matching sender `webContents` ownership and bound chunk size; `finish` commits atomically via `replaceFileWithRetry`, and `abort`, main-frame navigation, window destruction, or `prepareForQuit()` unlink `.part` without altering an existing destination file. The commit boundary is the start of the replace: a cancel accepted before it (including while `finish` waits for the file to close) returns `canceled` and keeps the original; after it, cancel and cleanup wait for the replace (Windows retries included) and the save completes. The renderer stops offering Cancel when it calls `finish`. An `open` invalidated by owner cleanup or `abortAll()` while the `.part` is being created closes and deletes it and returns `canceled`.

### Browser panel

- User, agent, and isolated-space pages use separate sessions from the app. A view without an approved partition would share app cookies. Session membership, checked in main, proves a guessed web contents id belongs to a panel view before capture or debugger access. Partition matching is exact, including complete validation of space partition names.
- The fixed-viewport capture path uses Chromium's visual viewport and measures the returned JPEG in pixels. The viewport clip is in CSS pixels, so its dimensions alone would be wrong on a scaled display. Fill mode keeps Electron's regular capture path and its existing fallback.
- Open-web panel sessions deny device and location permissions at both check and request stages, including device pickers. Electron's default grant would expose devices without user consent. Denial is intentional until a consent flow exists.
- Session cookies receive an expiry before quit because Electron otherwise discards logins that rely on them. Host-only cookies remain host-only, and an individual rewrite failure leaves that cookie unchanged.
- Sign-in popups retain their opener so they can post results back. Converting them to panel tabs or loading them in place loses that relationship. The exception is a GET popup a page opens while an agent's input action (click, hover, typing, a dialog answer) runs on it or within 5 seconds after: it becomes a background tab owned by the acting session, because the agent cannot see, drive or close a native window. That tab keeps the sign-ins of the page that opened it: a popup from the user's tab stays in the user's profile, so a report behind the user's login opens signed in. The user's own key, mouse or touch press on the page ends that window, so a sign-in the user starts right after an agent action keeps its opener. POST navigation stays in place when creating a tab would turn it into a GET. Popups belong to their panel window, do not count as remaining app windows, and cannot recursively open further windows.
- Panel driver scripts and annotation bindings run in isolated worlds, including cross-origin frames. Only the top overlay's own world holds the microphone binding, so page scripts cannot call it. Annotation cancellation can precede session creation; cleanup from the previous session can still be running when the next starts.
- Dialog handling stays available while Page.enable is pending because a dialog can block that command's response. Actions return when they open a dialog, and agent tabs answer dialogs immediately with the action's chosen response to avoid blocking the whole app window. Recorded dialog history is bounded because a page can loop on alerts.
- Pointer input uses the debugger session that owns the target frame and coordinates relative to that session. A click walks a short path into the target, then holds the press about 55 ms. A pressed mouse reports pressure 0.5, including while dragging, and a released mouse reports 0. Sending cross-origin input to the top page makes hidden-panel hit testing depend on app layout. HTML-draggable elements use scripted drag events because native HTML drag starts a system session the guest cannot intercept.
- Keyboard input is sent only while the page holds the window's keyboard focus, checked before every key event: Chromium routes a key sent to the page to whatever the window has focused, so without the check it lands in the chat composer. Typing also requires the frame that held focus at its start and the requested field to keep it, so a page cannot redirect later characters into another field or frame. The field is checked in its isolated world before each input. A page that moves focus inside a key-down handler can redirect that key's character before the check runs. Its release is not sent to the newly focused field; a page tracking pressed keys can retain that key until it resets its state. A renderer that does not supply a field target keeps the older single insertion. The frame check is `webContents.focusedFrame`, which is null unless the window's focus is inside this page. `isFocused()` was rejected: it is false whenever the app window is not the active one, which refused all typing while the user worked in another app, and in an active window it stays true for several milliseconds after focus left the page, which let the text into the composer.
- Browser press maps Shift with US digit and punctuation keys to the shifted character. The unmodified text remains the base character, and Control, Meta, and Alt chords insert no text. Browser type sends keys for US printable characters and inserts other text directly. Text over 512 UTF-16 code units is inserted at once so large fields do not time out halfway through. Typing stops if a user's tab opens a dialog; it cannot resume into a later action after that dialog closes. An agent tab answers its own dialogs and continues typing.
- Focus emulation keeps agent pages' controls and clipboard usable without taking the user's keyboard focus. It is reapplied before focusing actions because navigation replaces page state. Colour-scheme emulation is per page; changing `nativeTheme.themeSource` would change the app too. A white base canvas prevents transparent pages from showing the app behind them or capturing black.
- Only shell-staged upload files enter a page. Each file has its own folder and a single-segment filename so duplicate names survive and paths cannot escape staging. Files remain for a day because a form can read them later; age-based cleanup preserves files another app instance still uses.
- Favicons are fetched with the page's own session and returned as bounded data URLs. This preserves login cookies and avoids third-party requests from the app origin. Space views receive no shell-fetched favicon because that request could reach the user's resources on the space's behalf.
- A space's session exists only in memory and receives its blocking proxy before any view or tunnel port reaches the renderer. Only its own tunnel ports bypass that proxy. Proxy writes are serialized; closing a tunnel removes its port, and closing its window tears down its listeners. Space popups stay in place to prevent escape into the user's session.
- A panel page's HTTP authentication challenge (Basic, Digest) goes to the window that shows the page, which asks for a username and password over the page (`browser-panel-challenges.mjs`). Electron has no prompt of its own and cancels a challenge nobody answers, so without this the page shows the server's error body. Only that window can answer; a cancel or no answer leaves Chromium's default, the error body. Proxy challenges, app windows and panel popups without a host window keep the default cancel. Credentials go straight to Chromium, which keeps them for the session as a browser does; main never logs or stores them. Requests of one page that hit the same challenge share one answer.
- The panel still allows an untrusted issuer on loopback HTTPS pages. Other certificate exceptions apply only to main-frame HTTPS loads on IPv4 or IPv6 addresses, and only for an untrusted issuer, host mismatch, or invalid date. DNS names, including local names, get no Trust option. Electron does not report whether a name enforces HSTS; HSTS does not apply to IP addresses (RFC 6797 section 8.1.1). Only the local app window that shows the prompt can answer. Trust continues the original load, so a form submission does not need to be replayed. The exception stays in memory, keyed by Electron session, host, port and the SHA-256 leaf fingerprint shown in the prompt. The agent shares this trust when it shares the user's browser session for logins. Chromium reports one error, so proceeding can also accept other problems with the same certificate. Cancel, a replaced or stopped load, and tab teardown deny the pending challenge. The app's own windows keep their existing certificate handling.
- Clear Cache removes HTTP cache only. Site storage contains device settings, pins, and login cookies that cannot be recovered elsewhere. Browser-panel clearing is scoped to its validated partition and never clears app storage.

### Shutdown, updates, and SSH

- Every exit path flushes renderer caches, session cookies, and Chromium storage before `app.exit()`, which skips unload handlers. Signals use the same backend teardown as confirmed quit so managed children are not orphaned. Quit preparation (`prepareForQuit()`, owned by `quit-lifecycle.mjs`) has a 40 s deadline so a hung cleanup step cannot stall an in-app restart or quit indefinitely, while leaving room for `stopEmbeddedServer`'s 35 s shutdown window and detached OpenCode fallback killer. The idle check that decides about installing a downloaded update has its own 15 s limit before that deadline starts; no answer defers the update. An OS shutdown during that check starts the cleanup at once with the 3 s deadline. Server-service `detach()` is bounded to 5 s. Only the app's own shutdown limits SSH commands: it calls `shutdownAll({ remoteBudgetMs })`, which kills an unresponsive `ssh` within a shared 10 s budget and then runs the local cleanup. Connecting, reconnecting, a manual disconnect and the policy shutdown pass no budget, so a slow host is never cut off. A quit that reaches its deadline calls `tearDownSshLocally` before exiting: it waits for nothing (the detached ControlMaster is only sent `ssh -O exit`), and it also covers sessions whose teardown is still waiting on the remote (`disconnecting`).
- When an OS shutdown (`query-session-end` / `session-end` on Windows, `powerMonitor` `shutdown` on macOS and Linux) or a repeated quit signal arrives while a quit or in-app restart is already in progress, `quit-lifecycle.mjs` cancels any pending relaunch or install-on-quit and enforces a 3 s OS-shutdown deadline measured from quit start (exiting immediately if that window has already elapsed) instead of returning as a no-op behind `before-quit`'s `event.preventDefault()`. An OS shutdown also overrides a pending `updateInstallPending` handoff so the app exits cleanly without launching an installer into a reboot. Between `query-session-end` and `session-end` nobody knows yet whether the shutdown will happen, so an install that finished its cleanup waits: a quit ends it and the download stays, and a canceled shutdown lets it continue once the 60 s grace window passes.
- A main window that used to hide on Close releases its renderer after a bounded storage flush. The app and server stay available to activation and notifications. A direct remote runtime keeps a native notification stream across window recreation. A private-relay window hides on Close so its renderer can keep the tunnel connected. Mini chats retain their own close lifecycle, and detached context windows close with their owner.
- The tray and Dock keep their latest renderer snapshot while no main window is present. Native notifications continue independently. The snapshot refreshes when the main window returns.
- The in-process server gets its bounded stop before the detached OpenCode killer is considered. It owns terminals and other services too; external OpenCode remains externally owned. The killer signals the managed OpenCode's process group or tree by its process id and leaves whatever holds its port alone. Update installation bounds all cleanup, including SSH, while preserving the backend's own grace period.
- One pending update installation owns exit until handoff or failure. Duplicate restart clicks join it. Quit/install flags are set only after backend shutdown succeeds, so closing a window cannot bypass unfinished installation. The IPC result remains pending until quit or an installer error; failure after shutdown relaunches the current version because the embedded server cannot restart in place.
- The installer error grace period starts after cleanup. Linux package installation detaches the updater error listener because an unrelated check failure during an administrator prompt must not relaunch beneath the running install. Ordinary relaunch defers until its IPC reply can flush; the dev launcher owns dev relaunches and keeps HMR alive.
- Checks preserve downloaded state for the same version and preserve pending state on feed failure. Only authoritative no-update clears it. The pending record is assigned before fetching notes because download completion can arrive during that await. Cached download completion is authoritative even without an event; an older download never marks a newer record ready.
- Channel switches wait for the entire prior check, including GitHub fallback, before changing the shared feed. A mirror failure backs off for subsequent checks and downloads, and each running check keeps its own source identity. A missing Stable mirror feed is failure; an unpublished platform feed on GitHub (`ERR_UPDATER_CHANNEL_FILE_NOT_FOUND`) with no pending package remains no-update. Any other GitHub failure, offline included, fails the check.
- Canary defaults to its own feed unless the user chooses another channel. Stable after Canary permits the explicit downgrade, including package-manager downgrade flags; release builds do not downgrade. Changing channel discards the other channel's pending record.
- A downloaded update can be queued until the embedded server reports this process is idle. The dialog closes after the native queue confirms the request, and the user can reopen it to cancel. The queue lives in memory for this app run and for that downloaded version and channel; quit, cancel, Escape, or closing the countdown drops it and keeps the download. One watcher runs only while it is queued. The first idle period opens one 30-second countdown, including from the tray. Work that starts during it, or a wake from sleep, closes the window and waits for the next idle period before a new countdown. Reaching zero reads idle once more, then uses the same install handoff as Restart to Update. Update now in that window asks the same unsaved-page confirmation as Restart to Update, then skips the rest of the countdown and that last idle read and installs at once, even if work has started. Declining installs nothing and keeps the edits guarded. The confirmation belongs to the queued request: if that request is canceled or its release changes while the prompt is open, a late yes installs nothing and the edits stay guarded. The countdown closing is not a cancellation, because unsaved edits themselves read as busy and return the request to waiting while the prompt is open. A failed install stays available for an explicit retry and is not queued again. Queue, cancel, and status stay on local pages. Web, VS Code, hosted mobile, and Capacitor keep their own update behavior.
- Automatic desktop updates (`desktopAutoUpdateEnabled`, default `true` in `settings.json`, toggled in Settings → About) download eligible updates silently in the background after an update check and install a downloaded update silently without relaunching (`quitAndInstall(true, false)`) on user-initiated quit after `prepareForQuit()` flushes storage and stops background services. `electron-updater`'s built-in `autoInstallOnAppQuit` stays `false` so shutdown ordering is always owned by `performConfirmedQuit()`. Linux `.deb`/`.rpm` installs, process-signal exits, and OS shutdown/session-end exits (`query-session-end` with a 60 s grace window and `session-end` on Windows; `powerMonitor` `shutdown` on macOS with a 60 s grace window and on Linux) skip install-on-quit.
- An interrupted Windows install leaves one whole version, old or new, with its shortcuts and registry keys. Until the new version is unpacked, checked and written to the drive, the installer changes nothing that the old one needs (`resources/installer-swap.nsh`). An app opened again while a silent update unpacks keeps running, and that update ends and applies on a later quit.
- An AppImage update never empties the path the app was started from: a checked, executable new file is renamed over the old one, so a failed or interrupted install leaves the old or the new version there (`appimage-install.mjs`). The file keeps its name even when the name carries an older version.
- SSH setup searches home-installed tools and nvm explicitly because login shells omit interactive PATH setup. Installs use a user-owned prefix to avoid root-owned global directories. Existing OpenChamber installs are selected by version because an older PATH entry can shadow a fresh user-prefix install; nvm npm needs its sibling Node on PATH.
- SSH commands that do not consume stdin close it because Windows ssh.exe can hang with an open pipe. Askpass delegates prompts it cannot show to the user's configured helper. Raw SSH history stays in main and is classified before IPC; password-bearing probes are never logged because the remote shell can echo them.
- The remote CLI registry is authoritative for running servers. Registry failure is not an empty result. Reuse requires the intended password policy, version, and bind address; public system information alone proves no authentication. A responding server with another password remains untouched. Only CLI-owned daemons may be replaced, and an adopted daemon follows the instance's keep-running policy.
- Network-published SSH servers require a password. Bind changes are checked in both directions so disabling publication cannot leave an old all-interface daemon running. A pinned port must be freed before replacement; unregistered pinned-port servers still receive the reuse probe. Daemon stop uses CLI lifecycle ownership because the HTTP shutdown endpoint requires UI authentication.
- Default SSH startup opens its tunnel before probing the host entry, with a deadline and teardown on failure. A timed-out attempt is disconnected so it cannot later appear connected after Local fallback. Any disconnect, and app shutdown, cancels the attempt in flight and the monitor's pending reconnect. The attempt rejects with `SSH connection cancelled`. After the cancel it starts no new step: no status, no process, no write. A step already running finishes.
- A reachable local SSH tunnel is sufficient evidence that SSH itself is alive when no tracked forwarding process exists. ControlMaster probing is necessary only when that tunnel is unreachable.
- The tunnel says nothing about the server behind it: SSH keeps accepting local connections after the remote server exits, and closes each one unanswered. The monitor of a managed instance therefore also requests `/health` through the tunnel (`ssh-server-watch.mjs`). After 30 s of unanswered connections it reconnects like after a dropped tunnel, which starts the server again. A timeout does not count, because a busy server or a slow link would lose its tunnel and extra forwards. An update on the remote keeps its server down for the whole install, so before it reconnects the monitor asks over SSH whether one is running and waits it out: a reconnect would install over it. An external server belongs to someone else, so its instance keeps waiting for it.
- Diagnostics persist the embedded server's console output through electron-log. Its renderer preload is disabled: no renderer uses electron-log, and registering it in every session exposes `__electronLog` to browser-panel pages. Repeated browser-panel load failures are demoted within the warning window so a waiting dev server cannot bury genuine errors. Startup target diagnostics log origins only because paths and queries can contain credentials. `entry.mjs` starts Electron's local `crashReporter` (`uploadToServer: false`) after the single-instance lock so native and V8 crashes leave minidumps in `crashDumps` even when Windows Error Reporting is disabled, and logs non-clean `child-process-gone` and unrecovered `render-process-gone` exits.
- Renderer recovery counts crashes in a row, drops the saved layout on its safe-start reload, and eventually stops reloading. A short per-minute reload budget can reset between repeated layout-induced crashes and loop indefinitely; settings and the active chat remain intact.
- Packaged HTML bypasses cache because it names versioned assets; otherwise a newly installed app can keep loading the previous UI. HMR startup clears HTTP cache because regenerated dependency filenames can change under the same immutable cache key. V8 bytecode caching remains independent of that HTTP cache.
- Unpackaged Dock branch badges take precedence over unread counts so worktree copies remain distinguishable. The window's development tape ignores pointer input and is reapplied on document readiness because inserted CSS lasts only until reload.

## Decisions

### Why macOS uses vibrancy rather than window transparency

`desktopWindowTransparency` belongs to the local shell and defaults to on.
The early window reads it before choosing a material. Keep platform support
separate from the preference so an opaque window can enable blur in place.
After a successful write, every workspace changes material together. On
macOS it also drops its old geometry, and while the preference is off,
layout events cannot restart the backdrop. It also gets the opaque splash
colour behind the page: on a clear background, tiles Chromium has not drawn yet
show the desktop.
The renderer uses the solid web theme, including any custom window tint.

AppKit's sidebar material blurs what is behind a main window. The renderer lets it show only through the workspace tint. Both the early window and later windows use the same options. Linux's opt-in alpha channel is a separate feature that lets the theme control individual surfaces.

### Why Linux glass needs a helper and a restart

Compositors with `ext-background-effect-v1` (COSMIC) blur only windows that ask,
and Electron cannot ask. `native/window-blur` adds the request on the way to the
compositor. The connection and the window's alpha channel are fixed at launch,
so turning the setting on takes a restart; it reads
`after-restart` until then. While the helper runs, the setting switches live:
the window stays transparent and the page paints its background solid or clear.
`entry.mjs` waits for the helper before `ready`, because Chromium connects to
the display right after.

On Linux the setting is a file in `userData`, not `desktopWindowTransparency` in
`settings.json`. It is read before `ready`, when an `OPENCHAMBER_DATA_DIR` set in
a shell startup file is not known yet, so `settings.json` could be the wrong one.

The setting defaults to off on Linux, unlike macOS and Windows, because the app
depends on the helper process while it is on: if the helper dies, the app does
too. Where the compositor cannot blur, on X11, with the system title bar or
without the helper binary, windows stay solid and the setting is not offered.
The check runs at every launch; a helper that does not answer within two seconds
counts as no support.

A failing helper must not keep the app from opening, because the switch is
inside the app:

- `connectWindowBlur` (`linux-window-blur.mjs`) asks the compositor through the
  helper before Chromium gets its display. A helper that answered and then died,
  froze or drops connections leaves this start with solid windows and the
  setting as it was.
- Chromium can still fail on something that question does not exercise.
  `window-transparency-start` in `userData` says `starting` until the first
  window paints, then `shown`, and goes away on every exit that runs our code.
  A start that finds `starting` turns the setting off, stays on the compositor's
  own display and has the page say why once. A leftover `shown` is a kill, a
  crash or a dead helper after a working start, so it is only logged. Counting
  such exits would turn the setting off for people whose machine lost power.
  SIGINT, SIGTERM and SIGHUP exit through `quitDuringStart` until `main.mjs`
  takes them over, so logging out during a start leaves no record. Chromium
  puts its own handlers over them while it starts; `reclaimQuitSignals` takes
  the signals back before the main module loads, and Electron's `quit` event
  clears the record in between. `takeOverQuitSignal` adds the listener of
  `main.mjs` before it removes ours: the other way round Node drops a signal
  that arrived while the module was loading, and the app ignores it.
  If the record cannot be written, this start goes without the helper.
- `main.log` gets every launch failure and the helper's death. The helper writes
  its own errors and its death there through stderr, since the app closes too
  fast to do it. Lines from before the main module are held until the log opens.
  The helper keeps the file it was given, so after a log rotation its lines go
  to `main.old.log`.

### Why keep-awake follows the local server

The main process owns one blocker: Electron's `prevent-app-suspension` on macOS and Linux, and a system-required request on Windows (next entry). A phone can start a turn after every window closes, and a window can switch to a different machine. Only the local server knows which work still needs this computer. Its private `/api/desktop/work` stream runs only for the two modes that follow tasks. The last work snapshot byte in a read wins. Heartbeats carry no work state. After 15 seconds without bytes, the watcher closes the stale stream and reconnects. Confirmed idle starts a 5-second release delay. New work cancels it, repeated idle snapshots leave it in place, and AC power can hold the blocker independently. A lost or unknown signal keeps an existing working blocker for up to 30 seconds unless confirmed idle already set an earlier deadline. Repeated failures cannot extend either deadline. Resume connects for a fresh snapshot, drops responses from the old connection, and checks the power source again.

Settings take effect after the locked write succeeds. With no `desktopKeepAwakeMode`, `desktopKeepAwakeEnabled` maps true to Always and false or missing to Off. Only Always writes the old flag as true. macOS and Windows report power source changes. Other platforms offer Off, While working and Always. Quitting releases the blocker even when the server keeps running.

### Why Windows keeps awake through a PowerShell helper and not Electron's blocker

On Windows, Electron's `prevent-app-suspension` becomes an execution-required power request. It keeps the process from being suspended but does not stop idle sleep, so the computer slept on its normal timer with the setting on. Electron's other type, `prevent-display-sleep`, would stop sleep but also keeps the screen on, which the setting says it does not do. Electron has no type for a system-required request, so `createWindowsStayAwake` in `keep-awake.mjs` starts a hidden PowerShell that calls `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)` and then waits on its stdin. `powercfg /requests` lists it under SYSTEM as `powershell.exe`. The request belongs to that thread, so stopping the helper releases it. When the app exits or crashes, the helper's stdin closes and it exits too. A native addon or FFI would need a new dependency and a build for every Windows architecture. If the helper ends on its own, for example where PowerShell may not compile code, keep-awake reports inactive and the log says so.

### Why a detached panel checks the saved address before inheriting the runtime

A direct panel keeps its selected API URL and credentials. It takes the owner's reported `host:` or `url:` key only when it resolves to a saved host whose normalized `apiUrl` or `url` matches the panel's API URL, including the path. Before the owner reports a key, its creation-time key can qualify if its creation-time API URL also matches. The panel's explicit runtime or relay selection takes precedence. An unknown key or mismatched address leaves bootstrap unchanged; borrowing a stale key can hide the owner's worktree sessions or scope data to a different host.

### Why the detached panel follows explicit macOS window changes

On macOS, covering a window can emit `hide` while it is still visible, and hiding an already covered window may emit no event. The detached panel ignores the first case, follows `minimize` and `restore` directly, and receives the app's own window visibility changes from `window-hide.mjs` so it also follows a hidden or reopened owner when AppKit reports no occlusion change.

### Why the local window gets its token from main and never asks for the password

The UI password guards the server against browsers and other devices on the
network. Main starts that server and holds the password in its own settings, so
the window main opens on it proves nothing by typing it. At each launch main
issues a random client token in memory
(`packages/web/server/lib/client-auth/desktop-local-token.ts`) and gives it to the
local window with the rest of its runtime values. The server accepts it only
from a loopback peer and never through the relay, does not store it, and does
not list it among trusted devices. A token stored by an older build's password
login stays in settings for the local server of a skipped-server launch, which
main does not start and whose token it cannot issue. Because the token is known
before the server starts, the window paints its cached state at once; the lock
screen is for remote hosts, the web and mobile.

### Why one unlock opens every window and not one token per window

Each server keeps one client record per desktop install: the dedupe key replaces the previous record, so a device list shows the computer once and revoking it signs out all of its windows. Unlocking one window therefore revokes the token the other windows still send, and before this they locked each other in turn. Main now passes the new token to the install's other windows on that server, so one unlock opens them all. A token per window would end the loop too, but every window would ask for the password separately and the device list would fill with one record per window. Falling back to the session cookie when a token is revoked was rejected: it would let a revoked device keep working.

### When macOS updates use Squirrel's direct-Contents mode

Squirrel.Mac asks for an administrator when the app bundle or its parent folder is not writable. Its `SquirrelMacEnableDirectContentsWrite` user default needs only the bundle: ShipIt renames `<App>.app/Contents` instead of the whole bundle ([pinned implementation for Electron 45](https://github.com/Squirrel/Squirrel.Mac/blob/fffea30e4a339a7f7d69a3391314b72548d209bd/Squirrel/SQRLUpdater.m#L413-L419), [installer](https://github.com/Squirrel/Squirrel.Mac/blob/fffea30e4a339a7f7d69a3391314b72548d209bd/Squirrel/SQRLInstaller.m#L590-L615)).

- The packaged app sets it to `true` at startup only while the key is unset, the bundle and its `Contents` are writable with plain permissions (no ACL entry, file flag or sticky bit that could still refuse the `Contents` rename), and the parent folder is not: the one case where the mode removes a prompt. A fresh install, an install in a writable folder and a root-owned copy keep Squirrel's usual path; a root-owned copy still prompts until its permissions are repaired.
- A stored boolean is never overwritten. `false` is the user's opt-out (`defaults write <bundle id> SquirrelMacEnableDirectContentsWrite -bool false`). Electron reads a missing key and a stored empty string alike, so a non-boolean empty string counts as unset; Squirrel documents only booleans for this key. An enabled value is kept when the install or its permissions change later, because ShipIt reads the same key when it resumes or rolls back an interrupted install; with an unwritable bundle Squirrel still takes the privileged path, and with a writable parent the Contents rename works as well as the whole-bundle move.

### Why an agent's popups are told apart by a mark and a short window, and not by the action alone

The panel marks a page while an agent's input action runs on it; reading and waiting do not mark it, so a sign-in the user starts while the agent waits stays a window (`desktop_browser_agent_action`), and main keeps the mark for 5 seconds after, the time Chromium keeps a page's activation for opening a popup. A page often opens its popup after the action has returned: behind a timer, after a fetch, or once the agent answers an alert. With the mark limited to the action those popups came up as native windows again. Clearing the mark on the user's own key, mouse or touch press keeps a sign-in the user starts right after an agent action a real popup with its opener.

### Why panel pages get Chrome client hints from webRequest and Emulation

`session.setUserAgent` changes the UA string and can take an Accept-Language list, but Electron does not send `sec-ch-ua*` on navigations, and CDP `Emulation.setUserAgentOverride` updates JavaScript brands and workers of the attached target without putting those headers on the first navigation. Main therefore writes the reduced UA onto every `http:`/`https:` request and adds low-entropy client hints only where Chrome sends them, `https:` and `http://localhost` or `127.0.0.1`. Accept-Language comes from `setUserAgent` as the default and is not rewritten per request, so a value a page sets itself passes through. Google sign-in hosts get the Electron token in the User-Agent and no `sec-ch-ua*` headers, which would name a Chrome that the User-Agent contradicts. The panel driver sends the matching `userAgentMetadata` once the debugger attaches for the white page background, on every panel webview and on sign-in popups that use the panel session.

### Why window.open stays native

A preload wrapper that added `popup` to `window.open` features made `Function.prototype.toString` return the wrapper source, which bot checks treat as a replaced native function. Chromium reports `window.open(url)` without features as a new tab, the same as a target=_blank link, and Electron's window-open handler is not told whether the page keeps `window.opener`. So main allows both and decides in `createWindow`, where the new page exists: one whose `opener` is set (a scripted `window.open` without `noopener`) becomes a popup window with its opener, as a sign-in needs; one without (a link, a noopener open) is closed and its URL opens as a panel tab. That throwaway page may start loading the URL before it closes. `chrome.app` is filled on the existing `window.chrome` object, created where Chromium leaves none, such as an iframe. `csi` and `loadTimes` stay unset: JS stand-ins fail the same native `toString` check the `window.open` wrapper did.

### Why panel TLS has no trust_anchors extension

Chrome 152+ sends TLS extension `trust_anchors` (0xca34) when the Chrome Root Store has a configured Trust Anchor ID list. Electron 45 / Chromium 156 has `TLSTrustAnchorIDs` on by default but starts from a default `SSLConfig` with an empty list, so `--enable-features=TLSTrustAnchorIDs` does not add the extension. Filling that list needs Chromium plumbing Electron does not expose.

### Why a click approaches the target

A single `mousemove` onto the point, then a 4 ms press, is the CDP click pattern bot scripts look for. The driver walks four moves from a nearby point, then holds the press 55 ms, still at pressure 0.5.

### Why annotation messages use CDP arguments

CDP passes annotation payloads as values in the overlay's isolated context. The receiver function stays the same for every payload, and addressing the context directly avoids keeping a remote object handle.

### Why editor URLs and not editor CLIs for projects over SSH

A project on an SSH host opens through the editor's own link (`vscode://vscode-remote/ssh-remote+…` for VS Code and VS Code Insiders, `zed://ssh/…` for Zed) with `shell.openExternal`. The editor registers that link handler when it is installed, while a CLI such as `code --remote` is on PATH only when the user installed it. The `vscode-remote` handler of VS Code core hands the `ssh-remote+` authority to the Remote-SSH extension. VS Code forks such as Cursor, Windsurf and VSCodium use other remote SSH extensions, so they join the list only after each one is run against this link. That authority is the hex-encoded JSON `{hostName, user, port}` Remote-SSH stores itself, because VS Code lowercases a plain authority, which would change a user name written with capitals. The editors offered over SSH in the UI (`OPEN_IN_SSH_APP_IDS` in `packages/ui/src/lib/openInApps.ts`) are the ones `ssh-editor-url.mjs` builds a link for. The live run behind this list was on macOS; on Windows and Linux the same link goes through the same call and depends on the editor having registered its handler.

The editor connects with its own plain `ssh`: the default `~/.ssh/config` and only the host, user and port from the link, plus whatever SSH settings the editor itself adds (below). `ssh-editor-url.mjs` therefore resolves the instance's saved command with `ssh -G`, the same resolution its connection uses (an alternate config from `-F`, `-o` options, `%h` tokens in `HostName`), and resolves the command the editor would run the same way. The link is built only when both agree on host name, user, port, identity and certificate files, agent, `ProxyJump`, `ProxyCommand`, host key alias, known-hosts files, `PubkeyAuthentication` and `PreferredAuthentications`. It first tries the saved destination host, so a `~/.ssh/config` alias keeps its own keys and jump host, then the resolved host name. Otherwise the request is refused and the UI names the settings the editor would miss; they have to move to the host's entry in `~/.ssh/config`. In practice:

- Identity files and jump hosts work when they come from `~/.ssh/config`; `-i`, `-J` or a `-F` config in the saved command are refused unless the default config resolves to the same values.
- VS Code's Remote-SSH takes the port from `~/.ssh/config` for a host the config maps to another `HostName`, so the link gives such an alias no port; a saved `-p` that overrides the alias's port is refused for VS Code. Zed takes the link's port, so it opens there.
- An SSH password or an interactive prompt is the editor's own: it asks for it itself.
- SSH settings the editor adds itself are outside what the app can see, so the check holds only when none conflicts: a Remote-SSH setting that points at another config file, or a Zed `ssh_connections` entry for the same host, user and port whose own arguments (a key, a jump host) Zed adds to the link's connection.

The result tells apart a refused request (`instance-changed`, `unsupported`, `unresolved`, `settings-mismatch`) from `launch-failed`, where the OS had no handler for the link, so only the last one tells the user to check that the editor is installed.

### Why the Windows project folder button and not `shell.openPath`

On Windows, `desktop_open_in_app` for the file browser opens the project through the server's `openWindowsFolder` (`packages/web/server/lib/fs/windows-shell-open.ts`), the helper the project menu and the Files tree use. `shell.openPath` on a folder asks the shell for its `explore` action, which belongs to File Explorer, while a replacement file manager such as Directory Opus takes over only the folder's default action; the header button then opened Explorer where the menu opened the user's file manager.

### Why manual proxy rules and not a PAC script

Space isolation uses manual rules with `<-loopback>` and explicit per-tunnel bypasses. Chromium retains its implicit loopback and localhost bypass under a PAC script, allowing a space page to reach local services; a scheme-free dead proxy covers HTTP, HTTPS, WS, and WSS.

### Why asynchronous discovery and not synchronous subprocess scans

Installed-app discovery shares in-flight scans and awaits bounded subprocess lookups. Synchronous candidate-by-candidate lookups freeze the main event loop, and an unbounded lookup can keep every later scan waiting until restart; discovery cache versions change when result shape or matching semantics change.

### Why the shell probe ends on the shell's exit and not on its output closing

A job that a startup file leaves running (`sleep 600 &`, a port forward, a file watcher) inherits the probe's stdout and keeps it open after the shell exits, so an end-of-output wait never ends and startup and quit hang on the shared probe (#8019). The probe prints an end marker after `env -0` and finishes once the shell has exited cleanly and the marker is in the buffer; its own deadline ends an attempt whose shell exited without the marker, and a quit ends it at once. After that the probe keeps reading and discarding the job's output without holding the process open: a closed read end would kill a job that writes to stdout (a chatty watcher) on its next line, while the app runs. Deadline and quit send SIGKILL, because an interactive shell ignores SIGTERM and would run a hanging startup file to its end.

### Why a small renderer young generation

Streaming turns create short-lived objects, and macOS compression keeps the renderer's peak footprint charged after V8 returns memory. The 4 MB semi-space cap reduces that retained footprint; an explicit command-line V8 configuration still wins for measurement.

### Why the main process runs without Sparkplug

`entry.mjs` sets `--no-sparkplug` through `v8.setFlagsFromString` before the server's modules load. Baseline (Sparkplug) code was over half of this process's machine code: without it the code space holds about 7 MB less (7.1 to 2.8 MB) and the JS heap about 5 MB less, and the startup peak is lower, while startup CPU time stays within noise. The server here is mostly idle I/O, so the faster tier buys little. A runtime flag is enough for this one, unlike the young generation's limit, because V8 reads it each time it decides whether to compile a function with Sparkplug.

### Why the main process trims its heap when it goes quiet

Startup and an agent turn grow this process's heap far past what it keeps: right after launch the young generation is about 58 MB and the old generation holds about 20 MB of the burst's garbage, 140 MB in all against about 57 MB live. V8's memory reducer gives that back on its own, but only about 30 seconds later, and on a Mac that swaps the pages sit untouched long enough to be compressed and stay charged to the process after V8 frees them (`performance-engineering` skill, `references/desktop-memory.md`, *The figure follows the peak*). `idle-heap-trim.mjs` watches the process's garbage collections and, once none has run for 3 seconds and the heap holds more than 16 MB it does not use, runs the collection V8 runs on a low-memory signal (`gc({ flavor: 'last-resort' })`), at most every 30 seconds. The quiet check runs after pending callbacks and first takes the observer's pending records, so a collection that ran just before the timer and was not reported yet still counts as activity. Slack that a trim could not return does not count toward the next one (the baseline drops when a later check sees less), so a heap that keeps some unused space is not trimmed every 30 seconds. The `gc` function is taken from a `vm` context with `--expose-gc` on and the flag is turned off again, so neither the main context nor later contexts and workers (the workflow sandbox) get a `gc` global. It takes about 30 ms of an idle main thread. Measured on a packaged build with 5,652 sessions, six launches each, interleaved: the footprint 60 seconds after launch went from 149 to 216 MB (median 170) to 144 to 152 MB (median 146), and two minutes after an agent turn from 151 to 207 MB (median 173) to 149 to 162 MB (median 153). Without the trim the figure depends on how much memory the rest of the machine was using during those 30 seconds; with it, it hardly moves.

Capping the young generation instead does not work here: `--max-semi-space-size` set at runtime changes nothing, and `--semi-space-growth-factor=1` keeps the young generation at 2 MB but promotes the burst into the old generation, which reached 97 MB at 10 seconds with the same peak.

### Why zod is external to the main bundle

The server imports zod from `node_modules`. Bundled into `main.mjs`, the main process held a second copy of zod's code and its module-level objects. Both resolve to the same patched package in the app's `node_modules`, which `zod` in this package's `dependencies` keeps there.

### Why the bundles are rewritten to one byte per character

V8 keeps a script's source for the life of the process and stores it at two bytes per character when one character is above U+00FF. The translated menu, tray and update texts put `main.mjs` there: 1.6 M characters held as 3.2 MB. `bundle-main.mjs` rewrites such characters as `\uXXXX` escapes with `packages/web/scripts/one-byte-source.mjs` (its *Decisions* entry in `packages/web/DOCUMENTATION.md` says where an escape is safe and how the result is checked), and the bundle is held as 1.4 MB.

### Why a reduced tray animation cadence

Tray image changes cost CPU in both the main process and WindowServer throughout long-running work. Six eased frames at five changes per second preserve the roughly two-second cycle with fewer native image updates. Linux tray images stay panel-sized because StatusNotifier hosts can drop oversized images; monochrome geometric glyphs follow native menu-bar tinting.

### Why a downloaded update waits in the desktop process

The countdown and the installer handoff exist only in the desktop app. The embedded server sees every client's sessions, terminals, and scheduled work, so it answers whether this process is idle and the desktop process keeps the queue. The queue stays in memory for the current app run and downloaded release. Quit drops the idle queue.

When Quit would normally leave the server running, automatic installation requires a positive idle response. Check before deciding whether to warn about stopping the server and again after confirmation. Busy, missing and unreadable status leave the server running. A deferral marker in user data identifies the installed version, channel and target. Only the updater can confirm download readiness on the next launch. Explicit Quit and Stop Server keeps its normal shutdown behavior.

`update-transfer.mjs` sends versioned background download events to all windows. Failures include a short reason code so paths and signed download URLs stay out of the event. The desktop check includes the current snapshot for windows that opened during a transfer. A channel or version change clears the snapshot. `openchamber:update-progress` continues to serve the manual download command.

The local Mac rebuild uses `--dir`. Electron Builder only writes `app-update.yml` for Mac targets that include DMG or ZIP. The `afterPack` hook supplies the cache configuration for directory builds before signing. Even with a feed URL set at runtime, electron-updater reads this file when it opens the download cache.

### Why the Windows installer swaps versions in a transaction

electron-builder's installer first runs the old uninstaller, which empties the install folder file by file, then unpacks the new version into a temp folder and copies it over. A restart during that time left no `OpenChamber.exe` (#8220). Not starting the install while Windows shuts down covers only the restarts that begin first, and blocking the shutdown does not help against a kill or a power loss.

The installer now unpacks into `.update-new` inside the install folder, compares its size with the size recorded at build time (7-Zip reports no error for a full disk), writes it through to the drive, and moves the old version to `.update-old` and the new one into place in one NTFS transaction (TxF). Windows keeps all the moves or none, even across a power loss. Each entry at the top of the folder moves by itself, because Windows refuses to rename the install folder while any program has it as its current one. Renaming two whole folders would also need rights on the parent folder and leave a gap between the two renames.

Microsoft advises against TxF for new software but Windows still has it. Volumes without it (ReFS, exFAT) and a broken transaction log use plain renames: an error is undone at once, and a `RunOnce` entry starts the installer again at the next sign-in if it was interrupted between them. That run puts the old version back before it unpacks anything. Until that sign-in an interruption in those milliseconds leaves no app on such a volume.

### Why the installer replaces electron-builder's macros and not its script

`installer-swap-templates.nsh` redefines four template macros from the `customCheckAppRunning` hook. With `nsis.script` electron-builder no longer builds a separate uninstaller, which SignPath signing needs. `!macroundef` fails the build when an electron-builder update renames a macro. The old uninstaller is skipped for an update in the same folder, so the swap also protects the first update from a version that came with the old installer. Installing an older release over this one runs that release's installer, which has no such protection.

### How interrupted Windows installs are tested

`scripts/windows-installer-harness.mjs` builds installers from the real NSIS files under a test name and app id, so they never meet an installed OpenChamber. It ends the whole process tree, as a Windows restart does, and compares the install folder file by file with each known version: anything else is a mix or a hole. `scripts/windows-update-interruption.mjs` does the same with full-size installers at moments spread over the update and right after `.update-old` appears, which is when the swap starts. It installs and removes the app it is given, so run it on a disposable machine or with installers of the test app. Both retry a fresh install that ends with `0xC0000005`: electron-builder's installer sometimes crashes at its start, before it touches anything.

### Why AppImage updates do not use electron-updater's install step

electron-updater deletes the running AppImage first and then moves the download there with `mv`. A missing download, a full disk, or a kill during a copy from another filesystem left no app or half of one. It also gives a file with a version in its name the new version's name, so a launcher entry made by Gear Lever or by hand pointed at nothing. `makeAppImageInstallAtomic` replaces only the updater's `doInstall`: download, checksum, and quit order stay electron-updater's. The checksum is read again at install time because the file can have waited in the cache for days.

On one filesystem the download itself is renamed over the app, which needs no extra disk space. From another filesystem it is copied to `.<name>.update` beside the app first. A kill can leave that file; the next such install overwrites it. An AppImage the user removed while it was running is not put back. An install on quit does not run the new file, because `AppRun` exits at once there and starting it proves nothing.

The swap must be safe during a reboot on its own, without the shutdown check. Plasma on Wayland closes every window and waits for them before it asks logind to reboot, so the app sees an ordinary quit and starts the install; `powerMonitor` reports the shutdown only afterwards.

### Why an AppImage does not restart through `app.relaunch()`

`app.relaunch()` starts the executable inside the AppImage's mount, and that mount goes away when the app exits, so the app closed and never came back, for example after a failed install. `relaunchInstalledApp` (`linux-relaunch.mjs`) starts the AppImage file itself.

### Why the countdown is its own window

The tray has no page. One always-on-top window stays visible from there. Cancel, Escape, and closing that window drop the queue and leave the download in place.

### Why the installer has its own copy of `setInstallModePerUser`

When the registry names no earlier install folder, electron-builder 26.8.1 asks Windows for the per-user Programs folder and copies `NSIS_MAX_STRLEN` characters from an answer that is much shorter. When the memory after it is not mapped, the installer ends with an access violation (`0xC0000005`) before it shows a window or installs anything. The macro then restores its registers, so the answer was never used and new installs always went to `%LOCALAPPDATA%\Programs`. `installer-user-folder.nsh` is the same macro without that call.

electron-builder 26.12.0 fixed the copy, but also starts to use the answer, so a redirected Programs folder changes where new installs go. Moving to that version also changes how every other platform is packaged, so it is a separate step. `windows-fresh-install.test.mjs` runs both macros with page heap on, which puts an unreadable page right after each allocation and makes the crash happen every time. Its check of electron-builder's own macro fails once the update arrives: delete `installer-user-folder.nsh` then.

### Why native menu refresh follows content signatures

Tray live state belongs to the renderer and the native controller owns presentation. A signature of menu-affecting data avoids rebuilding native menus for unchanged snapshots without serializing images or handlers; native menu lifecycle events also cover keyboard opening for quota refresh.

### Why desktop file saves stream from the renderer into a main-process file sink

A main-process HTTP downloader (`session.fetch`, `webContents.downloadURL`, or `electron-dl`) cannot reach E2EE relay connections, would duplicate host-switch credential and header resolution, and gives the renderer a privileged network fetch boundary. Streaming 512 KiB chunks from `runtimeFetch('/api/fs/raw')` over awaited local-page IPC into a sibling `.part` sink keeps memory flat across local, direct remote, SSH, proxy-header, relay, node, and space targets with one code path, and keeps all network credentials in `runtimeFetch`.

### Why other pages at a saved host's address open in the browser and not in the host's window

A link at a saved host's address opens a host's window only when it names a session or is the page a host is saved at. Tailscale Serve or a reverse proxy can serve other pages at the same address under another path. Matched by origin alone, a link to one of them goes to a host's window, which cannot show it: the window only comes forward or opens on the instance, so the click does nothing (#7798). A session link opens a window from any path, because the web UI copies a message link from the page it is on, such as `/mobile.html`. When several hosts share the address, a link belongs to the one whose saved path it is under, or else to the first of them in the saved list (`findSavedHostForUrl` in `window-navigation-guards.mjs`). Navigation inside a window still accepts the host's whole origin, because host switching and extension frames load from it.

### Why a disconnect cancels the connection attempt and not only its processes

`SshConnectAttempts` in `ssh-connect-attempts.mjs` is the registry behind `ElectronSshManager.connecting`. Its `start` gives each attempt an `AbortController`. `disconnect()` and `shutdownAll()` call its `cancel` before they tear the host down: it removes the attempt's entry, so a later `connect()` starts a new attempt, and aborts the signal. `shutdownAll` tears the hosts down one after another. It cancels every attempt that is running when it starts before it awaits the first teardown, so none of them keeps working on its remote while another host is torn down. An attempt that a backoff timer starts later, while an earlier host is still being torn down, runs until `shutdownAll` reaches its host, which cancels that id again right before the host's own teardown. The cancelled attempt's `finally` removes only its own entry.

A new connect can start while the cancelled attempt is still finishing a step or its teardown, so the two share no files: the askpass helpers and the ControlMaster socket carry the attempt's number in their names. Waiting for the old attempt instead would hold the new connect for as long as a remote command. For the same reason a teardown publishes `idle` only when no newer attempt or session owns the id.

`connectBlocking` checks the signal after every await whose continuation publishes a status, starts a process, runs a remote step, sends the UI password or persists, and `ensureRemoteServer` checks between its remote steps. The helpers that run several remote commands get the signal and run them through `remoteRunner`, which checks it before each command, because the shared remote functions turn a failed command into a fallback and would go on to the next one. A new await of that kind gets a check too. The two polls, `waitForMasterReady` and `waitLocalForwardReady`, check the signal before each `ssh -O check` or `/health` request and sleep through `abortableDelay` between them. A cancel ends that sleep at once, so the attempt rejects within milliseconds and starts no further `ssh -O check` or `/health` request. Three checks carry a reason of their own. The check before `spawnMainForward` has no await between it and the call, because a forward started after a disconnect has no owner left to kill it. The check after `waitLocalForwardReady` comes before `issueClientToken`, because a disconnect frees the local port and the token request would send the UI password to whatever answers there. The check after `writeAskpassFiles` removes the files that step wrote before it throws, because the attempt has no session yet and a disconnect finds nothing to clean.

A failed check throws `SshConnectCancelled`, so the attempt rejects with `SSH connection cancelled` and skips its failure cleanup: the disconnect already left the host idle, and a newer attempt may own the id. A cancel that arrives during the failure cleanup of an attempt that failed by itself turns its rejection into the cancel too, so the monitor does not publish the old failure over `idle`. Electron's `invoke` hands a main-process error to the renderer as text, so `desktopSshConnect` in `packages/ui/src/lib/desktopSsh.ts` recognizes a cancel by the whole text Electron builds for it, `Error invoking remote method '<channel>': SshConnectCancelled: SSH connection cancelled`, anchored at both ends: a failure that merely quotes the name, as a remote host's output can, stays a failure. `connect()` registers the attempt before its first step, the teardown of the previous session, so a disconnect that lands during that teardown cancels the attempt and a second `connect()` there joins it. `disconnectInternal` does not abort, because it also runs first in every attempt and in the monitor's teardown of a dropped tunnel, where the host is still wanted.

Tearing the host down alone leaves the attempt running. `disconnectInternal` deletes the session and kills the children that exist at that moment. An attempt waiting on a remote command has none, so it resumes with its stale session, publishes `ready` over `idle`, persists the runtime and, on Windows, starts a tunnel that no later disconnect finds. Comparing the session an attempt registered with the manager's current one cannot cover the steps before `sessions.set`, and a per-id epoch counter needs the same checkpoints plus a second map beside `connecting`. Killing the children that `trackSshProcess` finds no `sshAuth` entry for would also kill the spawns that are legitimate before the attempt creates that entry. Dropping stale publications in `setStatus` leaves the spawns, the password request and the writes alone.

The monitor keeps an entry in `monitorTimers` for as long as it owns the host: the poll timer, then a claim while `reconnectAfterDrop` tears down a dropped tunnel, then the backoff timer of the reconnect. Every disconnect, shutdown and new connection clears that entry. `disconnectInternal` clears the id's entry before its first await, so `reconnectAfterDrop` starts the teardown, registers the claim and then awaits: the claim replaces the cleared entry and keeps the id marked as the monitor's while the teardown runs, which can take as long as a remote command. A claim that is gone afterwards ends the reconnect. The claim is a timer that has already fired, so every entry stays something `clearTimeout` accepts. The tick also ends when the session it watches is gone before it decides that a tunnel dropped, because its reachability checks await and a disconnect that lands meanwhile leaves nothing to monitor. A cleared backoff timer leaves the tick's promise pending, so nothing reconnects and the tick is collected. `shutdownAll` covers the ids in backoff or teardown: a backoff that ends while an earlier host is being torn down starts a reconnect, and `shutdownAll` cancels it, or tears it down when it already finished, as soon as it reaches that host. A policy shutdown through `stopSshTunnels` is therefore never followed by a reconnect. `reconnectAfterDrop` tells a cancelled reconnect from a failed one with `instanceof SshConnectCancelled`.

Limits: a remote command already running when the cancel lands can finish on the remote host. A managed remote server it already started keeps running until the next connect adopts it. A health request already in flight finishes within its 1 s timeout. A write of the host's URL or the local port already in progress also finishes and stays in place, as after a normal disconnect, because the next connect checks the port again. The fixed pauses of 100 to 250 ms around starting the forwards cannot be cut short.

### Why quit preparation is bounded and escalates in place on OS shutdown

Previously `performConfirmedQuit()` awaited `prepareForQuit()` with no overall deadline and returned immediately whenever `state.quitInProgress` was already `true`. When any cleanup await stalled during an in-app restart (such as an unresponsive remote SSH stop command, a stuck server-service detach, or a contended settings lock), a subsequent OS shutdown hit `before-quit`, called `event.preventDefault()`, and re-entered `performConfirmedQuit({ installOnQuit: false })` only to return as a no-op, leaving the process alive and vetoing Windows reboot indefinitely (#9178). Letting `before-quit` skip `prepareForQuit()` unconditionally during OS shutdown was rejected because healthy shutdowns still need the 500 ms renderer storage flush and fast teardown. Instead, `quit-lifecycle.mjs` bounds normal quit preparation to 40 s (matching `update-install.mjs` and preserving `stopEmbeddedServer`'s 35 s window before its fallback OpenCode killer) and enforces a 3 s OS-shutdown deadline from quit start — escalating any active quit in place, cancelling pending `relaunch` and `installOnQuit`, and exiting immediately if more than 3 s have already elapsed. During app shutdown the remote SSH commands are bounded individually and under a shared 10 s budget rather than only relying on the outer quit deadline, so a hung `ssh` subprocess is killed in time for `disconnectInternal()` to terminate local tunnels and remove askpass files. The 3 s deadline is shorter than that budget, which is why a forced exit has its own synchronous local cleanup.

### Why Copy Image in another process reads the image's URL in main

`electron-context-menu` copies an image with `webContents.copyImageAt(x, y)`, and Electron hit-tests only the primary main frame for it. Agent pages render in a sandboxed iframe, `HtmlRenderFrame`, and extension panes are cross-origin iframes, so both run in their own process. Copy Image on their images did nothing and showed no error, which #9434 reported. Electron closed the matching issue, electron/electron#45268, as not planned, so a frame-aware call is not expected.

`createCopyImageMenuHook` replaces the item's handler when the clicked frame or any of its ancestors runs in another process than the window's main frame. Every other image keeps `copyImageAt`. The replacement reads the bytes from `properties.srcURL`. A base64 `data:` URL decodes in place. An `http(s)` URL is fetched with `session.fetch` and `credentials: 'omit'`, so a URL the page chose receives none of the user's cookies. Redirects are followed: Save Image in the same menu requests the same URL through `session.downloadURL`, which follows them too and sends the session's cookies. The bytes go to `clipboard.write` as a `ClipboardItem` and never back to a page.

The format comes from the bytes. `nativeImage` decodes PNG and JPEG only, and `clipboard.write` with GIF, WebP, AVIF, SVG or damaged bytes resolves and writes nothing, which would look like a successful copy. A JPEG lands on the clipboard as a PNG, because Chromium re-encodes it. The decoder runs in the main process on bytes the page chose: a 48 KB PNG that declares 20000 by 20000 pixels took `clipboard.write` to a 3.1 GiB peak for about 2.7 s. An area above 8192 by 8192 pixels is refused before the write, which holds the same call to about 650 MiB. A body is cut at 32 MiB and a request at 15 s. A server that streams without end is cancelled at 32 MiB. Chromium stops reading after about 40 MiB in total, and the main process holds about 43 MiB more until the 15 s timer closes the socket. That cost is bounded, so the request has no explicit abort.

Limits: Chromium caps a URL that crosses from the renderer at 2 MiB, so `srcURL` is empty for a larger data URL. A `<canvas>` has no URL at all, and main has no reader for a `blob:` URL. Those images, and GIF, WebP and SVG, stay uncopyable from another process and show up as a warning in the log with a short reason. In an agent page, a click on a raster image opens the picture viewer, and its Download saves the file.

Rejected alternatives:

- `frame.executeJavaScript` on the clicked frame runs the app's script in the main world of an untrusted page, reads through a canvas that cross-origin images taint, can hang with the page, and gets no frame-relative coordinates in main.
- Attaching the debugger to the frame's target, and a hidden sandboxed window that rasterizes the image, put heavy machinery behind every copy and conflict with other debugger clients.
- A bridge from the agent page's bootstrap through preload IPC adds a cross-runtime contract for a desktop-only gap.
- A hidden window that loads the image and calls `copyImageAt` has no completion signal, so a failed copy looks like an unchanged clipboard, and a data URL over about 2 MB does not navigate.
- `capturePage` copies the rendered region, so display scale, cropping and overlays change the pixels.
- `clipboard.writeImage` does not exist in Electron 45, and an HTML-only clipboard entry does not paste as an image.
- Turning off site isolation or `IsolateSandboxedIframes`, or injecting a preload into every subframe, weakens the isolation of untrusted agent pages from the trusted UI.
- Decoding in the UI renderer couples the shared UI to a desktop clipboard gap.
- A Copy action in the picture viewer, which has Download and Share only, is a product decision for the maintainer.

### Window, discovery and update notes

A clicked notification target waits until the main window asks for it; a page that asks later than that has moved on. A browser panel frame may disappear between listing frames and reading one, and the plus sign is a key of its own (`+`, `Control++`). Linux app-discovery names are each part of another product's name.

A malformed stored host URL fails the probe while its label remains cosmetic, and a malformed configured base cannot match anything. Persisting a hidden window is best-effort because hiding must not fail when persistence does. The startup pause kept the heavy Node server away from the page that was loading while the Blood server starts on its own. Windows PowerShell expands `$` in double-quoted paths and treats curly quotes as the end of a single-quoted path.
