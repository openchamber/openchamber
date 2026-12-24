# Web: a modal fades in from its first frame

A modal waited two frames before it came in, so that its starting place was drawn first. With `animation="fade"` that drawing shows nothing, yet the browser lays out and paints the whole content for it. Settings, a window full of rows, stood still for that long after the click. The React app's dialogs start to fade in the first frame.

A fade now takes its starting look by computing the style in the first frame and starts there. Slides keep their two frames.

Tested: `web/nsh.test.mjs` (a fade enters in one frame, `none` in two) and a `loop pair` of Settings and the Timeline dialog.
