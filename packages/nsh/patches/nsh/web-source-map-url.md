# web: name a source-text module's source map by URL, never inline it

Patch: `web-source-map-url.patch` (nsh-platform-web `web/nsh.js`, `web/browser/runtime.js`, with tests). It applies after `web-dev-full-bundle-reload.patch` and keeps its restart block in `Player.runSource`: a replacement dev bundle still reloads the tab, and only the signature and the forwarding change to `sourceMapURL`.

## Why

`runSource` and `hotUpdate` take an ES module as source text (the dev host's bundles and hot updates, a player page that fetches a bundle). With a `sourceMap`, `moduleURL` appended it to the source as a base64 `data:` URL. V8 keeps a module's source for the page's life, so the map stays in memory with it. For OpenChamber's 33 MB development bundle and its 62 MB map, the module source is 110.9 MiB. Building it (TextEncoder, a binary string, `btoa`, the concatenation, the Blob) briefly takes several more copies of the map.

Measured in Chrome 158 on Linux, one NSH page alone in its own browser, the same stand:

| | renderer peak while loading | renderer settled | page ready |
|---|---|---|---|
| map inlined | 1573 MiB | 547 MiB | 35 s |
| no inlined map | 686 MiB | 477 MiB | 24 s |

A hot update kept its inlined map as well: in-place updates are modules of the app's realm, which keeps every module it imported.

DevTools cannot load a map from a `blob:` URL (`Network.loadNetworkResource` answers "Unsupported URL scheme"), so the map is not given one. A map served over HTTP is named by its URL, and DevTools loads it only while it is open.

## PR text

**web: `sourceMapURL` for `runSource` and `hotUpdate`; a source map is no longer inlined**

`runSource(code, { sourceMap })` and `hotUpdate(code, name, sourceMap)` appended the map to the module as a base64 `data:` URL. The module's source string, which the engine keeps while the page lives, then holds the whole map: for a 33 MB bundle with a 62 MB map, 111 MB per run and per hot update, and over a gigabyte at the peak while it is built.

This adds `sourceMapURL`: `runSource(code, { sourceMapURL })` and `hotUpdate(code, name, sourceMap, sourceMapURL)` end the module with `//# sourceMappingURL=<absolute URL>`, and DevTools fetches the map from there when it is open. A map given as text is no longer inlined; it is dropped.

What this needs from the dev server: serve each bundle's and each hot update's map over HTTP (for example `/bundle.js.map`, `/hot-<version>.js.map`) and pass its URL instead of the text in the page's `runSource` and `hotUpdate` calls. Until it does, the development host runs without source maps in DevTools. Error stacks are unaffected, since V8 never applies source maps to `error.stack`.

Tested: `web/browser/runtime-source.test.mjs` (the module names the map by an absolute URL, never inlines it), `web/nsh.test.mjs` (`runSource` passes `sourceMapURL` on and drops a text map; `hotUpdate` passes the URL).
