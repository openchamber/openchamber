# core and every backend: `layer="top"` keeps an overlay above the dialogs

Patch: `overlay-top-layer.patch`, declared for TSX in `overlay-top-layer.d.ts` (NSH's declarations come with the pinned CLI).

## Why

An `<Overlay>` is shown in its root view, and every backend keeps the modals presented over that root view above all of its children. A toast stack is an overlay of the window's root, so an open dialog's backdrop dims and blurs it, and the toast can't be pressed until the dialog closes. On the Web, phones included, a toast library sits above a modal dialog (sonner over a Radix dialog: the toast stays sharp, its buttons take clicks, the dialog stays open and keeps Tab and Escape). An app had no way to say "this overlay goes above the dialogs".

## PR text

**Overlay: `layer="top"` draws an overlay above the dialogs shown over its root view**

`OverlayProp::Layer` (TS `layer?: "default" | "top"`, Rust `Overlay::layer(OverlayLayer::Top)`) puts an overlay above the dialogs (modals) presented over its root view and their backdrops. The overlay stays where it was in the tree and in the core's root view, so the keyboard does not change: the core routes Escape and the back button to the dialog above it (`under_dialog`), Tab stays in the newest modal, and the overlay keeps its own `onCancel` once no dialog is shown. The core sends the layer to the platform as `ViewProps::top_layer`, and each backend keeps the view above the modals and lets presses reach it:

- Web: the view gets `nsh-top-layer` (`z-index` 200, above `.nsh-modal`'s 100 and below the alerts' backdrop at 1000), comes after the newest modal in the root (`raiseTopLayers`, so screen readers read it after the dialog), and `scopeFocus` leaves it out of the views a modal makes inert. An alert still makes it inert. `trapTab` keeps Tab in the modal; a modal with no Tab stop now takes the focus itself instead of leaving Tab to the browser, which went to the toast (or the page).
- macOS, Linux (GTK), Windows: `raise_modals`, which keeps the modals (and the images of those leaving) last in their host root at the end of each batch, appends the host's top-layer children after them. Each backend picks the topmost child first; their Tab scope stays the newest modal.
- iOS: a modal is a presented view controller, above any view of the root. While one is presented, the surface's top-layer overlays move into a window of their own one level over the app's (`top_layer.rs`), in a layer placed where the root is, and back once none is; `finish_navigation`, which every presentation and dismissal goes through (a batch, a presentation that waited for a dismissal, a deferred stack, a split), moves them. The window is never key and has no root controller (status bar and orientations stay the app's); it takes no touch of its own (`PassWindow`), so touches outside the overlays reach the modal; a touch tracker on the layer reports `onTouch` in the root's coordinates.
- Android: a modal is a dialog window over the activity's. While a modal's window is on the screen, the surface's top-layer overlays move into a `TopLayer` in that window's decor, a sibling over the modal's container (the modal's fade or slide leaves them still), placed over where the root is (`TopLayers.offset`); they go back when the window goes, or to the modal under it, keeping the order they stack in (`TopLayers.marked`, `TopLayers.moveAll`). The layer claims only touches a view in it takes or its own `TouchTracker` follows, so the rest reach the modal; `FOCUS_BLOCK_DESCENDANTS` keeps keys and Tab with the modal, and screen readers read the layer after it. The flag rides in bit 3 of the ripple int of the view props (`encode.rs`), which no earlier Java runtime reads: a runtime without `TopLayer` reads the same layout and leaves the overlay where it was.
- Web with `dialogs: "viewport"`: unchanged. Modals are popovers in the browser's top layer there; a top-layer overlay would have to become one too.

Both mobile hosts keep top-layer overlays over a dialog until its dismissal completes. Android packaging requires the patched Java dex built by scripts/nsh-android-dex.sh (commit 28756288b3); the stock 0.9.0 dex ignores the flag.

Default is `"default"`: nothing changes unless an app asks.

## Tests

- `nsh-core`: `a_top_layer_overlay_is_marked_for_the_platform_and_leaves_the_keyboard_to_a_dialog`.
- `nsh-platform-web` (`modal-tab-browser.test.mjs`, headless Chrome): "An overlay above the modals is drawn over them and takes the pointer, outside their Tab cycle" and "Tab in a modal with nothing to Tab to keeps the focus on it, not on a toast over it"; `a_top_layer_overlays_mark_reaches_the_player` (wasm32).
- `nsh-platform-web` (`nsh.test.mjs`): the stand-in roots of its dialog and alert tests have `children`, since presenting a modal now looks there for overlays to raise. Without them eight of those tests stopped inside `present`, before they checked anything.
- `nsh-platform-linux`: `an_overlay_above_the_modals_is_raised_over_them` (GTK, `xvfb-run`).
- `nsh-platform-android`: `view_props_encode_a_top_layer_overlays_mark_as_the_ripples_bit_3`; `TopLayersTest` (plain JDK) for which modal's window holds the overlays, where the layer goes, and that overlays moved between the root and the layers keep their stacking order.

Tried in OpenChamber's web build against the React app on one stand: with a toast up, opening a dialog leaves the toast sharp above the dimmed, blurred backdrop, as React does; a click on the toast reaches it and keeps the dialog open; Tab stays in the dialog.
