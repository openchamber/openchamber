# web-popup-looks-with-less-motion

With reduced motion a popup in the browser fades in and out instead of appearing and leaving at once.

Two things took the fade away. `PopupPresence` dropped the popup's starting and ending looks, so it had nothing to fade from. And `.nsh-reduce` stopped every transition of every view.

In a browser the looks now apply, and of a view's transitions the opacity still runs: `view_css` writes `--nsh-fade:opacity` for a view whose transition includes it, and `.nsh-reduce` keeps that one property. Size, place, colors and keyframes still change at once. This holds for every view with an opacity transition, not only popups, as CSS does on a page without a rule against it.

`--nsh-fade` is registered as not inherited, so a view inside a fading one does not fade by it.

On the other platforms the engine runs the transitions and drops them all under reduced motion. A popup there still comes and goes at once. Sheets and dialogs have their own motion and are unchanged.

Tested: `crates/nsh-base/tests/base/popups.rs` (reduced motion in a browser and on a Mac). The style rule has no test of its own: that crate builds only for the browser. `loop pair --held` with a scenario of `reducedMotion: true` that opens and closes a menu shows it.
