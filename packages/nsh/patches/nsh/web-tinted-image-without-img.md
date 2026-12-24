# Draw a tinted image without an `<img>`

A tinted image, which is how apps draw their icons, is a view whose background
shows through a mask. The view also held a hidden `<img>` with the same
source. The browser loaded it, laid it out and kept it for nothing.

The `<img>` is now in the view only when it draws, or when something waits for
it: a placeholder, a fade, or an `onLoadStart`, `onLoad`, `onLoadEnd` or
`onError` handler. It is added and loads when the tint goes or such a handler
comes later, so an image that loses its tint is blank until it has loaded.

Opening a chat adds about 95 fewer elements to the page.
