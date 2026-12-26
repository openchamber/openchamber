# An engine part may stand inside an element of the page

A terminal, an editor, a diff, a canvas, a web view and a video stay parts of
the engine when the screen around them is elements of the page
(`web-page-seam.md`). They need a place there.

- `seam.place(node, element)` puts a view's own element into `element`, so the
  browser clips, scrolls, hides and stacks it. The view keeps its parent in the
  engine's tree, for events, context and removal.
- `seam.mirror(node, scroller)` makes a scroll view stand for a scroller of the
  page. It draws nothing and shares the offset both ways, so the engine still
  knows which rows are in sight and where its menus go, and can scroll to one.
  From a placed view `ancestors` goes on over these stand-ins, so a wheel over
  wide code scrolls the page around it and not the code sideways.
- `seam.settle()` runs the engine and draws the canvases before the frame being
  made is painted. Called from a ResizeObserver it keeps a part at its
  element's size in the same frame.
- `seam.takesInside(target, element, kind)` tells whether a view inside takes a
  press, a wheel, a context menu or a file, so that the page's elements around
  it get only the rest. `scroll` asks for a scroll view inside: a listener
  around it hears the wheel without taking it, as among the engine's views.
- `Canvas` is asked of the layer like the engine's other components. It calls
  the engine with its node and failed on an element of the page.

Without a layer nothing changes.

Drop this patch together with `web-page-seam.patch`.
