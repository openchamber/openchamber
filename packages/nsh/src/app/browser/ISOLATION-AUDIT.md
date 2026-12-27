# Browser preview isolation audit

Scope: the Browser tab and the dev-server pages it opens. Files and Markdown
viewers and Local/Machine extension webviews have their own contracts.

Status: open on web through `src/host/page-frame.tsx`, and on macOS where the
crate is built with `nsh-engine-drafts`. The findings on NSH's plain `WebView`
below still hold for Android and iOS, which stay on hold, and are why web does
not use it.

- **Web.** Checked next to React, with the same results in both: the sandbox
  tokens, no access to the app's document or storage, no bridge, no top
  navigation or dialogs, popups that stay sandboxed, no authorization header
  and no referrer. As in React, a page on the app's host with another port gets
  the app's host cookies, because cookies ignore ports.
- **macOS.** `webview-page-isolation.patch` gives a view with a
  `dataPartition` neither the `nsh` message handler nor the injected bridge.
  The panel always names a partition. Scripts of the app run in a content world
  of their own. A space's page is made only after its network rules exist, and
  a page that needs a tunnel never falls back to its direct address.
  `BrowserNative.engineDrafts()` is false in a build without the patches, and
  then the panel is not offered. Agents do not drive the panel on macOS yet
  (`browserOpensForAgents`).

## React baseline

- **Electron storage and credentials.** `packages/electron/main.mjs:857–860,
  975–980,1049–1066` uses named user and agent sessions, rejects unapproved
  partitions, strips guest preload overrides, disables guest Node integration
  and enables context isolation. The session preload is the browser
  compatibility preload. The app's runtime bearer and privileged desktop
  bridge are exposed by its own preload (`packages/electron/preload.cjs:17–51,
  202`). The panel's separate HTTP-auth exchange keeps credentials in the
  panel's Chromium session (`packages/electron/DOCUMENTATION.md:82`).
- **Electron navigation.** The regular panel can browse the open web. Its
  permission and device checks live in `packages/electron/main.mjs:942–973`.
  A space uses a per-space in-memory session and a deny-by-default proxy, with
  only its granted tunnel ports exempt (`main.mjs:1017–1037`;
  `packages/web/server/lib/spaces/DOCUMENTATION.md:998–1020`). A separate
  session alone cannot replace that proxy: the desktop API can be on loopback
  without a password. The UI prepares the space proxy before mounting;
  attach-time reapplication is asynchronous.
- **Web and hosted mobile.** `packages/ui/src/components/browser/BrowserFrame.tsx:19–25`
  uses a normal iframe with `allow-scripts allow-forms allow-same-origin
  allow-popups`. Its document uses the browser's origin storage and ordinary
  cookie rules. There is no dedicated credential partition or frame-level
  redirect allowlist here. The Hub tunnel listener validates its advertised
  destination against the app origin (`packages/ui/src/lib/browser/devTunnel.ts:212–215`).
  That check does not cover direct addresses or later navigations. Hosted mobile bypasses
  the native bridge probe (`packages/ui/src/apps/MobileBrowserSurface.tsx:19–31`).
- **Capacitor.** The same React iframe is used after the probe. The probe
  accepts literal `true` and treats rejected calls as false
  (`packages/ui/src/lib/browser/mobileDevTunnel.ts:149–151`). Android
  requires the Web Message Listener and no legacy bridge; native tunnel
  startup rejects if that predicate is false
  (`packages/mobile/android/app/src/main/java/com/openchamber/app/MobileDevTunnelPlugin.java:95–118`).
  iOS installs a main-frame-only dispatch wrapper
  (`packages/mobile/ios/App/App/AppDelegate.swift:219–231,430–442`).
  Its probe returns true (`MobileDevTunnel.swift:166–170`); that reports the
  dispatch design, not a separate cookie store or absence of a handler name.
  Capacitor keeps saved client tokens with connections and stores additional
  proxy headers natively (`packages/mobile/README.md`, *Runtime Model*).
  Preview tunnels use the app transport for the tunnel connection, then load
  the guest from a loopback origin (`packages/ui/src/lib/browser/mobileDevTunnel.ts:96–101`;
  `packages/ui/src/lib/browser/devTunnel.ts:248–278`). The origin and frame
  checks are not proof of a separate browsing-data context.

## NSH candidates

- **Desktop CEF, `93051f83b9`.** `packages/nsh/src/app/browser/index.tsx:77–118,
  124–159` starts engine acquisition from the Browser tab, chooses CEF for an
  eligible tab and otherwise uses the system WebView. The per-space store key
  at `desktop-page.ts:12–25` is a routing label. The host registers the view
  and forwards HTTP-auth answers (`desktop-page.ts:45–46,80–100`).
  `packages/nsh/ext/openchamber-native/src/cef_spike/engine.rs:494–507,654–669`
  passes a dedicated profile path to the child and does not clear inherited
  environment variables at that launch point. Neither the profile name nor
  the route proves credential isolation, absence of a guest bridge, or
  navigation/network containment. The retained packaged run established
  download and checksum rejection only.
- **Ordinary desktop and web, `5d6412f57c`.** `packages/nsh/src/app/browser/index.tsx:78–111`
  passes a partition only when a desktop bridge and partition support exist.
  `desktop-page.ts:12–25` advertises partition stores on macOS only.
  `packages/nsh/src/ui/browser-pane.tsx:105–127,216–238` uses the NSH `WebView`
  and retries a restored URL directly after an unclassified resolver failure.
  The ported `browser-frame.tsx:41–47` delegates to an optional renderer; it
  does not enforce iframe policy. In the inspected NSH engine source
  `368061d77`, `crates/nsh-platform-web/web/nsh.js:9093–9115` chooses
  `allow-same-origin` from the initial URL and allows sandbox-escaping
  popups. It does not set `credentialless` there. That source is not a
  substitute for proof against the sealed shipped player.
- **NSH Android and iOS.** `packages/nsh/src/app/mobile-shell/MobileShellView.tsx:221–229`
  does not supply `browserProps`; `packages/nsh/src/ui/mobile-browser-surface.tsx:19–38`
  renders nothing for an absent result. The inspected NSH Android engine
  `368061d77`, `crates/nsh-platform-android/java/com/longbridge/nsh/WebBox.java:92–93,
  175–200`, enables DOM storage, installs `nsh` through a JavaScript
  interface and delegates top-level navigation. The message interface also
  exists in the Android candidate engine reviewed for `5f3fd658`.
  The inspected iOS engine at `368061d77`,
  `crates/nsh-platform-ios/src/web.rs:82–116,523–556`, uses default
  WKWebView storage unless the caller requests incognito and adds an `nsh`
  script-message handler even in that branch. The navigation check applies
  to the main frame and new windows, not every network request. Neither
  default WebView is a verified bridge-free preview context.

## Proof needed to lift the hold

On each exact packaged target, seed only synthetic app storage, cookie and
credential markers in an isolated test instance. Establish the app-side
positive control first. Load `tests/fixtures/browser-preview-isolation/index.html`
from a controlled fixture origin, report only its marker status, and assert
that both the app marker and privileged bridge are absent. Check the
server's request log for the synthetic app cookie and authorization header;
JavaScript cannot observe HttpOnly cookies or request headers. Verify that
any storage made available to preview belongs to that preview context by
reloading it and checking the app's marker remains intact. A preview with
storage disabled needs an independent check of its credential context.
Repeat across the supported navigation and popup paths and with the
isolated engine unavailable, asserting there is no fallback guest or
request. Space previews separately need their existing network containment
guarantee. Ordinary application and extension-view tests cannot lift the hold.
