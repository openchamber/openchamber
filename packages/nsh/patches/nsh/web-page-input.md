# Page DOM takes input before the views

What the app draws as elements of the page (`web-page-seam.md`) sits inside a
view of the engine, whose player listens on the root and the window. Without
this patch a press on a button of the page also pressed the view around it, a
field of the page was no field to the player (a click did not focus it, Space
scrolled, letters fired shortcuts), and Return could both press a control and
fire a shortcut.

`seam.input(hooks)` lets the layer answer first, from the player's own
listeners, so that every event has one order: what the page takes ends there,
the rest goes on to the view that holds the page and those around it. A
part of the engine inside the page (`web-page-hosts.md`) comes before the
page's elements around it: they are asked once more after the views, with
whether a view captured the key. The
root hears wheels passively, so an element that may keep one has a blocking
listener, `guardedWheel`. `seam.touches(place)` gives the
layer the responder system of `gesture.js` for its elements, with the same
Rust arithmetic for `PanResponder`. `seam.engine.viewOf(node)` is the element
of a view, for what is placed beside one.

Without hooks nothing changes. With hooks and before the engine has started,
keys and pointers still reach the page.

Drop this patch together with `web-page-seam.patch`.
