# In a browser the app's signal graph runs in the page

The browser player kept signals, memos, effects and owners in Rust, so each
read, write and run crossed from JavaScript into Wasm and back, several
thousand times per click.

The graph is now JavaScript (`web/browser/reactive.js`), with the scheduling
of nsh-core's `reactive.rs`, which native apps still run on. Rust keeps what it
needs from it: cleanups that go with the current owner, and Rust values
mirrored to signals. The rows of an `<Each>` moved along (`dom.js`).

Three things differ from the graph in Rust. An error thrown in one call no
longer comes out of the next, unrelated call. An effect made during a flush no
longer runs early in the place of a disposed one. The order of runs under a
root whose owner is gone does not depend on the garbage collector.

Drop this patch when the engine's browser player keeps the graph in the page
by itself.
