# web-tracked-states-keep-hover

A view whose classes change under the mouse goes back to its resting look when the mouse leaves.

When the states a view tracks change, the core keeps the ones still tracked (`Core::update_tracking`), and so do Linux and macOS. The page forgot them all except the focus. The mouse leaving then changed nothing in the page's own record, so the core never heard of it and kept the view hovered until the mouse came back and left again.

The sidebar's session search showed it: its classes change when it takes the focus, so after a click into the chat it kept its hover fill. A press held while its view's tracked states change likewise keeps the press, so the release is reported instead of leaving the view pressed.

Run `node --test crates/nsh-platform-web/web/mouse.test.mjs` on the materialized engine.
