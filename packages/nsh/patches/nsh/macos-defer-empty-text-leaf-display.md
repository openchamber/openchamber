# macOS: Defer drawing newly created empty text layers

Creating a leaf layer requests a full display before the text mount can
schedule it. An overscan leaf can draw on that request and then draw again
when the mounter finds it in view. Skip the initial request only for a new
text leaf whose view does not have text yet; the first text mount already
requests display at the right time. Layers with preexisting text and canvas
layers keep their first display request.

In a Mac2 diagnostic A/B on the same binary, with about 41,450 points of
scroll over 15 seconds, content-layer draws fell from 1.42 to 0.84 per
display-link tick (41% fewer). Row/view pairs drawn twice dropped from 404 to 4.
The 472 overscan callbacks tied to the early empty-text request went away;
the 704 callbacks tied to deferred visibility remained. First sampled
WindowServer frames following a fast jump and the settled frames matched
in a 1,374,450-pixel transcript region.

The `draw_on_show` regression case updates a visible, mounted empty text
leaf. It checks the leaf's accessibility text, the resulting pixels and
one draw callback after the update. The native `late-text` case passed
on Mac2, and the ordered 83-patch series applies to the verified
NSH 0.9.0 archives.
