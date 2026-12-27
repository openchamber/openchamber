# web: Say which pointer a mouse event came from

`MouseEvent` declares `pointerType`, `pressure`, `tiltX` and `tiltY`. In the browser the page sends all four and the core keeps them, but the object built for a TSX handler left them out, so `event.pointerType` was `undefined` in `onMouseEnter`, `onMouseMove`, `onMouseLeave` and `onMouseUp`. The other hosts set them (`nsh-js`).

`browser/events.rs` now sets them too. The fixture behind `nsh_browser_test_mouse_events` sends a pen's values, and `web/browser/reactive.test.mjs` expects them in the handler's object.
