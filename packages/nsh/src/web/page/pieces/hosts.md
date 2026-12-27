# Parts of the engine inside a page

`pieces/hosts.ts` puts `Canvas`, `webview`, `video`, `Terminal`, `Editor`, `DiffView`, `DataTable` and `Plot` into the page. App code writes them as before.

- The part is an element of the page (`pg-h`) that gets its class and style. The engine's view fills it from inside, so clip, scroll, visibility and stacking are the browser's. Padding and `direction` go to the part itself, because a terminal pads its own screen. So do the other props, and the `ref` is the engine's own.
- CSS gives the size, never the content. A part without a height is 0 high.
- One ResizeObserver tells the engine a new size, and `seam.settle()` has the part drawn before that frame is painted. A diff learns its height only by being drawn, so the observer then reads the size of the placed parts once more. Nothing reads layout while the page scrolls.
- `Terminal`, `Editor`, `DiffView` and `DataTable` also need their place, for menus, drags and the rows in sight. Each page scroller around them has a hidden scroll view in the engine that shares its offset. Only a change of size around a part, a press on it or focus in it reads its place again. A part moved by something else has an old place until then, which nobody sees.
- A terminal is told no size that a glide only passes. While an animation or transition changes the size of anything around it (`size-moves.ts`, whether the page or the engine started it), its part keeps `holdSize` set. A program redraws its screen at every size it is told. When the last one ends or is cancelled and no other took over, its box is read once more and that size applies at once. The terminal's own 80 ms wait is left for drags.
- A part whose element has no size, as under `display: none`, is hidden in the engine too and keeps its state.
- Input goes to the part first; `guestTakes` tells the page's elements around it what is left (`events.md`).
- A page root may stand inside a part, as a dialog's does inside a surface left to the engine. The reset of the page's own `div` rules stops there, and `partAround` takes the nearest of `.pg` and `.pg-h`.
- When the element's owner ends, its views in the engine are removed.

To add a part, name its tag in `LEAVES` or its component in `PLACED`.
