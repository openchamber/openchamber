# The app may draw a part of itself as elements of the page

In the browser every element of the app is a node of the engine in Wasm, which
also lays it out. The app can now install a layer of its own
(`globalThis.__nsh_page` in the app's realm, `dom.page` in `dom.js`). What is
rendered inside `within(true, ...)` is then made, filled and given its props by
that layer, and `hold` puts the result into a view of the engine. A component
the engine draws itself is asked of the layer first.

Without an installed layer nothing changes. The layer and its contracts are in
`packages/nsh/src/web/page`.

Drop this patch when the engine's browser player can make plain elements of the
page by itself.
