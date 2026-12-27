# web-undrawn-layout-animation

A layout animation replaced before the browser drew it starts from the frame still on screen.

`shownFrame` read where the running animation has the view. An animation that was only just started has not been drawn, but its negative delay already puts it a frame ahead. React's panels step on animation frames, so a panel that opens and closes within one turn never moves there. Here the same panel ran back from about 23 px: an issue link without a connected account opens a tab, finds nothing to show, closes it and opens the browser, all before one frame.

The browser says whether an animation still waits for its first frame (`Animation.pending`). Until then the view shows the frame it had before, which is kept as `_frameFrom`. Closing back to that frame then animates nothing.

Run `node --test crates/nsh-platform-web/web/frame-animation.test.mjs` on the materialized engine.
