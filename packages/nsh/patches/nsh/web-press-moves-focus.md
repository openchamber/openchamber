# web-press-moves-focus

A mouse press on a page moves the keyboard focus as a browser does: to the nearest Tab stop around what was pressed. A press outside every stop takes the focus from the stop that had it.

The page prevents the browser's own focus change on a mouse press, because that also starts a text selection. It only blurred a text field. A pressed button therefore never had the focus: Space and Enter did not repeat it, Tab started from the beginning, and a dialog it opened had nothing to give the focus back to on close.

What stays:

- A press inside a `focusable={false}` view leaves the focus where it is, as `preventDefault` on `mousedown` does on a web page. Completion lists and format toolbars use it. A view with a context menu does not count: there `focusable={false}` only keeps Tab off the wrapper, and the row inside takes the focus.
- Only the primary button moves the focus. Touches keep the browser's own behavior.
- The focus shows no ring: the last input was the pointer, so `focus-visible:` stays off. `focus:` classes and `onFocus` do apply, as after `focus()`.

Run `node --test crates/nsh-platform-web/web/nsh.test.mjs` on the materialized engine.
