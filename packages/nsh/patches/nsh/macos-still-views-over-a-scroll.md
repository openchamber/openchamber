# macOS: What lies still over a moving scroll view is drawn from one picture

The window server draws every layer over a changed part of the window again on each frame. OpenChamber's message field lies over the end of the chat, about 140 layers that stay the same while the chat scrolls.

While the offset of a vertical scroll view moves, a view over it is now a rasterized layer (`still.rs`): Core Animation keeps a picture of it at the screen's scale and renews it when something in it changes. At rest it is drawn as before, so a blinking caret does not renew the picture for good.

Only a view that shows 20 views or more, is at most half as tall as the scroll view with what hangs out of it, starts at a device pixel and is under no transform becomes a picture. A view with a backdrop, glass, a blend mode, a shader, a GPU view, a video or a hosted native view in it never does, because these show or draw what a picture of its layers lacks; one with an engine animation in it does not either, because that would renew the picture on each frame. When such a thing is somewhere inside, the parts beside it that hold 20 views or more still may; nothing inside a view with a backdrop, or inside a popup shown in its own panel, does. The choice is made again whenever views were placed, a view gained a backdrop or a blend mode, or the window moved to a screen of another scale.

Measured in OpenChamber on Mac2 (macOS 27, 60 Hz, 2x), window server while the chat scrolls, message field as a picture four times in two launches: 3.2 to 5.1 points of a core less, against 33.7 without. Without the message field at all: 3.1 to 7.7 less.

`still::tests` check which places fit. `tests/native/over_scroll.rs` checks the layers in a window (`NSH_OVER_SCROLL_CHECK_ONLY=1`).

Drop this patch when the engine keeps still layers out of the window server's work itself.
