# Let a right click find the image

An `Image` in a browser is a view with an `<img>` inside, and the `<img>` took
no pointer events. A right click therefore landed on the view, and the
browser's menu had no Save image or Copy image.

With a mouse or a touchpad the `<img>` now takes pointer events. Presses still
reach the view, because the events bubble. A view with `pointerEvents` "none"
or "box-none" keeps its image out of the way as before, and a tinted image has
no `<img>` to find. On a touch screen nothing changes: there a long press on
an image would open the browser's menu over the app's own.

A headless browser draws no menu, so this has no unit test. Check it by the
target of `contextmenu`, which must be the `IMG`.
