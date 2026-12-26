# Text typed before the engine, and the page's own menus

`web-start-before-engine.patch` keeps shortcuts until the engine is there. Some
things pressed that early were still lost.

- Typed text. The app knows which field it is for, the engine knows the order.
  `__nsh_start.keep(typed, event)` puts it into the queue of the shortcuts. Once
  the engine is there, `typed(moved)` runs in its place among them. `moved` says
  whether a shortcut ran before it, so the app looks again where the text
  belongs. A key that ends a chord goes to the shortcut and is no text. A click
  that forgets a shortcut forgets the text typed after it too.
- Shortcuts the browser has a use for, such as Ctrl+K and Ctrl+P. The browser
  focused its address bar or opened its print dialog, the window lost the focus
  and the kept key was dropped. The app knows its shortcuts and calls
  `__nsh_start.claim(event)`, which stops the browser and keeps the key.
- Components of `nsh/base`. Before the engine an export with a capital letter
  drew nothing, also when the page layer has that component. It now goes through
  `component` of `dom.js`, which asks the layer first (`web-page-seam.md`). So a
  menu's button is there from the first frame, and a click opens it. Exports of
  other modules still wait: the page only holds a place for those.

Tests: `browser/early.test.mjs`.

Drop this patch together with `web-start-before-engine.patch`.
