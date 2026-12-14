# PR draft: web view stores, HTTP sign-in and file grants on macOS

OpenChamber's desktop browser panel keeps its logins apart from the app, asks the user for HTTP sign-ins, lets an agent attach files the user staged, and pictures its pages. NSH 0.9.0's macOS web view has no API for any of these. These patches add them; they stay outside `patches/nsh/series`, and OpenChamber uses them only when its crate is built with `nsh-engine-drafts`.

Apply in this order to the NSH 0.9.0 crates (each applies with `patch --fuzz=0 -p1` after the ones before it):

1. `webview-color-scheme.patch`: `WebViewRef.setColorScheme("light" | "dark" | "system")`. On macOS an explicit scheme sets the view's AppKit appearance, so `prefers-color-scheme` follows; `"system"` removes the override.
2. `webview-data-partition.patch`: a `dataPartition` prop on web views. Web views with the same name share a persistent `WKWebsiteDataStore` of their own (`dataStoreForIdentifier:`, macOS 14), apart from the app's default store; before macOS 14 such a view gets a store in memory, never the default one. The name is read when the view is made, as `incognito`. `clear_web_partition` removes cookies and/or caches and site storage from one named store; the default store is never cleared.
3. `webview-http-auth.patch`: HTTP Basic and Digest challenges of a view whose app called `on_web_auth_challenge` go to the app with the whole protection space (scheme, host, port, realm, method, earlier failures). `respond_to_web_auth` answers one challenge with a credential for that request only, or cancels it. A newer challenge, a navigation, the web content process ending or the view going cancels a waiting one. TLS trust, client certificates and proxy challenges keep WebKit's handling.
4. `webview-file-input.patch`: `grant_web_file_choice` gives existing files to the next `<input type="file">` chooser of the document showing now, in its main frame, within a short time, if the chooser takes that many files. Anything else shows the open panel as before. The open panel's answer now reaches only the document that asked: a page that navigated away meanwhile gets nothing.

5. `webview-capture.patch`: `capture_web_view` renders the page with WebKit (`takeSnapshotWithConfiguration:`) as a JPEG: the visible viewport, whatever app UI covers the view, with no Screen Recording permission.

6. `webview-partition-rules.patch`: partitions whose name starts with a registered prefix load only the `http://host:port/` and `ws://host:port/` prefixes the app allows, through a compiled `WKContentRuleList` (blocks every request kind), with WebRTC off (no web view without that switch) and DNS prefetching off where WebKit offers it, and their web views are made only once the rules exist. Rules are replaced live on every view of the partition, on any surface. `webview-data-partition.patch` keeps one in-memory store per partition before macOS 14.

7. `webview-open-window.patch`: `window.open` and `target=_blank` go to the app's listener with Electron's dispositions (`new-window` when the page gives window features, `background-tab` with Command, `foreground-tab`), the POST flag and the referrer; it answers at once: nothing, in place, a popup window of its own made with WebKit's configuration (so `window.opener` works for sign-in popups; `window.close()` closes it), or handled by the app.

`webview-color-scheme.patch` changes `nsh-js`, which `patches/nsh/crates` lists.

What to verify before opening the PR, on a macOS 14 or later machine and once on macOS 13:

- **Color scheme:** two pages reporting `matchMedia("(prefers-color-scheme: dark)")`; set one to light, dark and system, navigate, and check the other is unchanged.
- **Partitions:** two partitions and the default store, each logged in to a test site; relaunch and check each keeps its own login; clear cookies of one, then caches of another, and check the rest are untouched. On macOS 13, check a partitioned view never sees the default store's cookies.
- **HTTP sign-in:** a Basic and a Digest stand: a right answer, a wrong one (the next challenge has an earlier failure), a cancel, a navigation and a closed view while the challenge waits (each cancels it), and a proxy challenge (WebKit's own handling).
- **Page capture:** a page under an app overlay comes out whole; Retina scale; a view mid-navigation; no Screen Recording prompt after `tccutil reset ScreenCapture`.
- **Partition rules:** a restricted page's fetch, XHR, WebSocket, image, iframe and navigation to another origin are blocked; an allowed tunnel origin loads; a view rendered before the rules exist is never made; adding and removing a port applies to a shown page.
- **New windows:** a sign-in popup that posts back to its opener and closes; `target=_blank` and Command-click; a POST form with `target=_blank` loads in place; a popup's own `window.open` loads in the popup.
- **File grant:** a grant used by the next main-frame chooser; refused in a child frame, after navigation, after expiry, and with two files for a single-file input (each shows the open panel); the open panel's answer is dropped after navigation.

No engine or app compile was run. GTK and Windows have none of these yet.
