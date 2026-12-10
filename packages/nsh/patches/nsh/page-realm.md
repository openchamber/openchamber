# web: run the app in the page's realm on request (`realm: "page"`)

Patch: `page-realm.patch` (applies to nsh `main` at 368061d77). The bench applies the same change to the 0.9.0 runtime the pinned CLI ships (`bench/web/patch-runtime.mjs`), and the gate's VS Code extension (`bench/vscode/extension.js`) turns it on with `"realm": "page"` in the page's `#nsh-app`.

## Why

A VS Code webview serves the extension's files through its service worker (`https://file+.vscode-resource.vscode-cdn.net/…`). That host does not exist on the network; only the worker answers it. The worker controls the webview's document, but not the `about:blank` frame NSH creates as the app's realm. Inside a VS Code 1.148 webview (Electron 43, Chrome 150), measured over CDP: in the document, `navigator.serviceWorker.controller` is set and `fetch` of `browser.<digest>/loader.js` answers 200; in a new `about:blank` frame of it, `controller` is null, and the same URL fails as a script and as `fetch` ("Failed to fetch"). So the bootstrap fails to load and the page shows "This app could not be loaded. could not load the browser facade: … (status 200, application/javascript)". The status in that message is from the probe `fetch` in the document, which the worker does answer.

## PR text

**web: `realm: "page"` runs the app in the page's own realm**

The browser host runs each app in a hidden `about:blank` frame, and falls back to the page's own realm only when the page has an opaque origin. A page whose frames cannot load the app's files has no way to opt into that fallback. A VS Code webview is one: its files are served by the webview's service worker, which controls the webview's document but not the `about:blank` frame, so the frame's bootstrap script fails to load ("could not load the browser facade") although the same URL loads in the document.

This adds a `createPlayer` option, `realm: "page"`, that takes the same path as the opaque-origin case: the app runs in the page's realm, one app per page. The packaged page passes `"realm"` from its `#nsh-app` JSON through, so an embedder that rewrites the page (a VS Code extension) turns it on without a page script of its own. The default is unchanged.

Tested: the published TSX app (List, TextView, Input, a page host module), packaged with 0.9.0 plus this change, inside a VS Code 1.148 webview under `default-src 'none'; script-src <webview> 'wasm-unsafe-eval'; style-src <webview>`: it starts, renders, takes keyboard and IME input, copies and pastes, and follows theme changes; without the option it fails with "could not load the browser facade".
