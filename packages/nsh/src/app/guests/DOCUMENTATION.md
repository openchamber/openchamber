# Guest panel host

The host side of third-party panels (SDK guests): what React's `components/layout/PluginPane.tsx` does around its sandboxed `<iframe>`, for the `PluginPane` unit's NSH `WebView`.

`installPluginPaneHost()` (`index.ts`) registers `usePluginPaneConnection` with the unit's seam (`src/ui/plugin-pane-host.ts`) and, where the engine has no `MessageChannel`, installs `LocalMessageChannel` as the global one, so packages/ui's item receipts (`lib/guests/item-store`) get a port the frame channel can carry. `AppRoot` and `MobileShell` call it after `bridgePackagesUi()`. Every `PluginPane` mounted without its own `frame` and `bridge` (`GuestHosts`, panels and pages through `GuestPanelContent` and `MainLayout`, the attach dialog, status headers, file editors) then gets the host; the unit fixture passes `frame` and gets none.

## Pane contract

- `GuestPane({ mode, active, testID? })` looks up the local `PluginContextPanelMode` in the catalog. A panel with an HTML entry resolves its package URL through `useGuestFrameUrl`. It preserves the scoped frame grant or asset URL token. If the selected runtime itself uses a relay, the resolver returns a document instead, which runs in a sandboxed child of a trusted wrapper (`src/host/guest-frame-page.ts`). In a browser every page runs in that wrapper, because the engine draws a `WebView` as an iframe there. A service-only entry uses the native `GuestSurfacePane`. It never mounts `PluginPane`, whose missing-entry cleanup would remove the tab.
- `MachineGuestPane({ nodeId, guestId, active, block?, onResize?, pinnedDirectory?, pinnedSessionId?, testID? })` is imported directly from `machine-guest-pane.tsx` in the integrated app. It looks up that exact pair in the machine catalog. It reads the restricted HTML wrapper from `loadMachineGuestDocument`, which fetches through the selected runtime's authenticated node routes. The WebView receives HTML without the runtime or node credentials. The guest runs inside the wrapper's `sandbox="allow-scripts"` iframe with its own restricted document policy. A panel takes the item left for it in `lib/guests/item-store` through React's `usePanelItem` and passes it on after the page's `hello`. A press on an attached item's chip in a machine's chat leaves one there. Opening the same item again sends it again.
- The desktop and mobile shell use these same panes. They own catalog and scope sync, tab visibility, title and close. Panes do not start a catalog or scope writer. `active` hides an inactive WebView and disallows SDK requests. The shell unmounts panes on catalog or scope loss. Each frame is keyed by runtime and installation identity; a runtime switch also retires the old bridge and aborts a machine document read.
- The SDK bridge sends ready state on `hello` and on load. The machine host sends ready only when the effective directory belongs to the named node, and sends session metadata only for a session on that same node. Machine requests go only to `answerMachineGuest`. The wrapper reports with every message whether a person just clicked in the page, so links, copying, `open-session` and a block's answer need a real click, as in React.
- Existing web, Electron, VS Code, hosted mobile and Capacitor paths are unchanged. NSH desktop and mobile add no listener, credentials, capabilities or enterprise exceptions. Existing server extension approval and node-route checks still decide what the selected runtime will serve.

## Service-only viewer

Like React's undocked shared surface, the native viewer exists only while the tab is shown. The retained shell tab reconnects to the server's latest frame when it is shown again. The viewer subscribes only for an approved local installation in the current catalog and folder scope. A machine scope, an installation change, a hidden or removed tab, or a runtime switch retires the client and releases its viewer ID and image. A late frame cannot update its replacement.

`GuestSurfaceViewer` uses React's `SurfaceClient` for the frame and input protocol. The direct NSH socket uses the active hub and allows one exact `/api/guests/:id/surface/ws` path. An active runtime relay uses its normal WebSocket bridge. Both use the runtime's URL-token resolver and the existing server approval and origin checks. The native pane displays the latest PNG or JPEG through an object URL and acknowledges its sequence when the image loads or fails, so the server keeps at most one frame in flight per viewer.

## How a frame talks to the host

React frames a guest in `<iframe sandbox="allow-scripts">` and talks over `postMessage` with structured clone. NSH's `WebView` carries strings only (`window.nsh.postMessage(string)` out, `WebViewRef.postMessage(string)` in, delivered as `window.dispatchEvent(new MessageEvent('message', { data }))`), and a page in it is the top window, so the SDK's `window.parent` is the page itself. The transport closes that gap without changing the SDK:

- The page side is one self-contained function, `installGuestShim(window, EventTarget, btoa, atob)`, in plain JavaScript (`src/host/guest-frame-shim-page.js`, typed by `guest-frame-shim-page.d.ts`, re-exported by `src/host/guest-frame-shim.ts`). It reads nothing from module scope, so the same text runs in the page and in the tests. The script injected with `injectedJavaScriptBeforeContentLoaded`, `GUEST_FRAME_SHIM`, is a string literal in `src/host/guest-frame-shim.generated.ts` (committed, do not edit): `"(" + that file's function source + ")(window, EventTarget, btoa, atob);"`. It cannot come from `installGuestShim.toString()` at run time: nsh-js 0.9.0 compiles release bundles to QuickJS bytecode with `Strip::All` (`nsh-js/src/bytecode.rs`), which drops functions' source text. The file is plain JavaScript so that the generator copies its text unchanged, with no TypeScript transpiler whose output could differ between machines. Regenerate after any edit to the page side, from `packages/nsh`: `node tools/guest-shim/generate.mjs` (or `bun tools/guest-shim/generate.mjs`). Every `scripts/nsh` command runs `tools/guest-shim/generate.mjs --check` first and stops when the committed literal differs from what the generator would write now. That check compares file text: it is a freshness check of a generated artifact, not a behaviour test. Behaviour is tested by `tests/host/guest-frame-shim.test.ts`, which calls `installGuestShim` directly on a stand-in window (NSH runs no code from strings, and the runner may strip source too) and checks the literal's opening and call line. The shim installs only in the top frame, so a frame inside the guest page keeps its real parent. In a browser the `WebView` is itself a frame: the injected call passes `framed`, the shim then installs only below the top window and takes the host's strings from the window around it. It replaces `window.parent` with a frozen object whose `postMessage(message, targetOrigin, transfer)` sends `{ kind: "message", data, ports }` as JSON through `window.nsh`. In the capture phase it takes every string `message` event whose `source` is `null`, the host's own (a frame inside the page posts with its window as `source` and keeps its messages), stops it, and dispatches a new `MessageEvent` with the decoded data, `source` the fake parent and `ports` proxies, so `connectHost`'s `event.source === target.parent` check holds for the host and for nothing else. A string that is not an envelope is dropped. `window.open` returns `null`, as in the sandbox without `allow-popups`.
- Bytes: an `ArrayBuffer` or a typed array (`Int8Array` … `Float64Array`) travels as `{ "$oc": "bytes", "type", "base64" }` and is rebuilt on the other side; a plain object that has a `$oc` key travels wrapped as `{ "$oc": "object", "value" }`. Nothing else is special: `undefined` and functions drop as JSON drops them, a `DataView` becomes `null`.
- Ports: a host transfer (the item receipt) gets an id `h<n>`; the host keeps its end, the page gets a proxy (`postMessage`, `close`, `start`, `onmessage`, `addEventListener('message')`, queued until started as a `MessagePort` is). Posts on either end travel as `{ kind: "port", id, data }`, a close as `{ kind: "port-close", id }`. A real `MessagePort` the page transfers gets an id `g<random>-<n>`, fresh per document so a reloaded page never reuses an id, and the host side a `LocalMessagePort`; React never reads a guest's ports, and neither does this host, which closes them. When the host-side end of a carried port closes (after the posts already sent on it are delivered, so the SDK's receipt `postMessage(null); close()` arrives), its id is freed and the page is told (`port-close`); closing the channel's own end, at unmount or on the page's `port-close`, frees it without a message. The host keeps at most 64 open guest ports per frame and ignores further guest ids. An envelope over 32 MiB (above the SDK's largest payload, a 20 MB file editor snapshot as base64) or nested deeper than 64 is dropped before it is parsed, and a non-finite number is sent as `null`, as JSON writes it.
- `src/host/guest-frame-channel.ts` is the host end: it parses each string with a zod schema (`guestWireEnvelopeSchema`, the data a JSON value), decodes it, and posts replies encoded. `read-message.ts` validates the decoded message with the SDK's `guestMessageSchema`, answers a malformed tracker request with an error as React does (`refuseTrackerMessage`), and sets the frame's own provider id on attach, start-session and session-link.

## The host

`useGuestFrameHost` (`use-guest-frame-host.ts`) is React's `PluginPane` hook code, run under `useHook`: the same stores and hooks, the same frame URL (`useGuestFrameUrl`), the same handshake (`hello` pushes the host state, connects a file editor, registers the resolver and sends a background action), the same ownership checks before every answer, and the same effects table handed to packages/ui's `answerGuestMessage`. The `WebView`'s send function stands for the iframe's `contentWindow`: a pane that unmounts, a new frame source or a new `hello` ends the earlier owner, so late answers to it are dropped (a late `generate` result is kept for the next listener), as in React.

Isolation (`pluginPaneWebViewProps` in `src/ui/plugin-pane-host.ts`):

- `incognito`: no website data survives the frame, as the opaque-origin sandbox keeps none; a guest's storage goes through the host's `guestStorageOperation`.
- `allowNavigation`: the frame URL's own host, or `[]` for a relay `html` document, since the app's `webview.hosts` grant is `*`.
- `javaScriptEnabled`.
- Links go through `openGuestLink` (the SDK's `openUrl`), never as navigation; `window.open` returns nothing.
- Nothing the page posts reaches the desktop bridge or a `desktop_*` command: the page's only channel is this transport, and every message goes through `guestMessageSchema` and `answerGuestMessage`.

### Why an exact URL and a locked parent

The native navigation allowlist matches hosts. It does not establish that an incoming message came from the extension's exact package URL. The URL frame enables its injected bridge only at that URL and stops posting when native navigation reports another URL. A per-mount channel key from the document-start injection keeps other documents and native messages from child frames out of the SDK parser. Native `postMessage` does not bind an already queued send to the committed document, so a navigation racing that send remains a limitation. Each trusted HTML wrapper forwards only messages from its own sandboxed iframe, and the local relay wrapper relays host ports through a browser `MessageChannel` where the child needs a transferable port.

The shim defines `window.parent` as non-configurable and confirms that reading it returns the same frozen parent used for the synthetic SDK events. If an engine refuses the definition or the readback, the bridge stays off. This check is about transport identity. Code in the same guest script world can still synthesize events for its own listeners or interfere with its own SDK. Capability authorization stays in the host and server; it does not trust the guest's copy of `window.parent`.

## Extension pages with unsaved changes

`guest-page.ts` follows the full-screen page open in the shell and closes it when its extension leaves the scope or the catalog. A page may say it has unsaved changes (`page-dirty`, offered as `features.pageDirtyGuard`). Whatever then takes its place goes through `guardGuestPageLeave`, and `GuestPageLeaveDialog`, mounted with `GuestActionHosts`, asks first. A page that closes itself, loads another document or loses its extension leaves without a question. The browser asks on its own before the tab closes. The desktop app does not ask yet before its window closes.

## What differs from React

Answered `UNSUPPORTED` (the SDK's code for a host that lacks a feature):

- Popovers (`popover-open`, `popover-close`, `popover-anchor`): `GuestPopover`, `GuestPopoverSheet` and `popoverHost` are not ported; `features.popovers` is off.
- The microphone (`microphone-open`): NSH has no Web Audio; `features.microphone` is off.
- The model picker (`pick-model`): it needs a click in the frame, which the host cannot see in a `WebView`; `features.modelPicker` is off.

- A chat block's answer (`answerBlock`) from a local page that has no wrapper, which is the desktop app without a relay: nothing there can attest the click, so a call answers `UNSUPPORTED`. Everywhere else the wrapper reads `navigator.userActivation` and the answer is accepted only from a click. React also checks `document.activeElement`; the host cannot see it here.
- A page of another machine cannot write to the chat, attach, generate or start a session (`chatRequest` in React's `useMachineGuestFrame`): the consent dialog is not ported, so these answer `UNSUPPORTED`.

Other differences:

- Typography in the ready context is React's fallback fonts at 14 px, and the radius is React's fallback: React reads `--font-sans`, `--font-mono`, `--text-markdown` and `--radius` from the DOM. The device's insets and keyboard are zero (React measures CSS safe areas); the form factor and pointer follow `isMobileSurfaceRuntime` and `useTabletLayout`.
- Page colors are the page's own (`usePageColors` without `DockedPanelSurfaceContext`), also in a docked guest page.
- Device storage (`scope: "device"`) needs IndexedDB, which NSH has not; `features.deviceStorage` is off and the host passes no device store.
- Toasts (`toast.ts`) keep React's rate limit and put Copy and OK on the native toaster's action and cancel buttons instead of `GuestToastActions`.
- Item receipts work with the `LocalMessageChannel` this module installs; if the engine had its own `MessageChannel`, a receipt port would not be recognized and the item would be delivered without one.

## Unadmitted modules used

The test build tolerates `check-imports` findings (`scripts/nsh` with `OPENCHAMBER_NSH_TEST_BUILD=1`); none of these is proven by `tools/shared-ts`, and none has JSX of its own in its import graph beyond `sync/sync-context.tsx`, which the app already loads.

- `components/layout/usePanelItem`, `components/layout/openGuestFrameSurface`, `components/sourceBoard/openTrackerItem`, `components/chat/chatColumnSession`, `components/chat/message/parts/foregroundShellStop`
- `hooks/useEffectiveDirectory`, `hooks/usePageColors`, `contexts/useThemeSystem`, `lib/device`, `lib/runtimeSurface`, `lib/url`, `lib/openchamberEvents`, `lib/opencode/client`, `lib/i18n/useI18n`
- `lib/guests/`: `capabilities`, `files`, `frame-subscriptions`, `generate`, `host-linear-request`, `knowledge-effects`, `navigation`, `oauth`, `oauth-store`, `open-url`, `resolve`, `service`, `shells`, `start-session`, `storage`, `tabs`, `useGuestFrameUrl`, `useGuestTracker`, `workspace`, `workspace-effects`
- `stores/useConfigStore`, `stores/useGlobalSessionsStore`, `sync/background-shells`, `sync/input-store`, `sync/sync-context`

The targeted sweep input for the original local host is `tools/shared-ts/guest-host.tsv`. Run from `packages/nsh` on the proof worker:

```sh
bun tools/shared-ts/sweep.ts --modules tools/shared-ts/guest-host.tsv --jobs 1 --install src/host/install.ts
```

Review the verdicts before admitting passed imports with `tools/shared-ts/admit.ts`. Machine imports depend on the shared node and guest routes in the integrated tree and need their own sweep there.

## Native WebView proof

Run from `packages/nsh` with Bun, `jq`, the SDK built, the target NSH toolchain installed, and a fresh unauthenticated OpenChamber loopback test server with a project:

```sh
OPENCHAMBER_NSH_SERVER=http://localhost:<port> OPENCHAMBER_NSH_PROJECT=<project> \
  sh scripts/test-build/guest-webview-proof.sh macos /path/to/guest-webview-proof.log
```

Use `windows` or `linux` on the matching headed runner. The script installs a static fixture in the real guest catalog, starts the test build in a native window, presses the fixture's rail button, and logs the receipt only when the app displays it. The fixture calls the real SDK, checks the top-window parent lock, waits for ready, and makes `tracker.filters()`. It has no tracker grant, so the expected result is the host's `NOT_GRANTED` reply. A timeout, a malformed reply, and unexpected tracker access do not produce the receipt. This proves the local document and both directions of the SDK transport without a tracker account. It does not prove successful tracker data reads or the machine pane.

The same script installs a second fixture with an approved `service.surface` and no HTML. Its service responds with a PNG frame on the shared surface protocol. The headed test verifies that the frame's title is visible on opening the pane and again after switching to Git and back. The headless tests feed `SurfaceClient` over a fixture socket to verify that a hidden pane disconnects, returning gets a newer frame, and losing scope or runtime clears the former frame.
