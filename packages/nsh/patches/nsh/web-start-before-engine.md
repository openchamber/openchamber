# The app's code may start before the engine is there

After a reload the browser has the app's code long before a cold or slow
engine is compiled, and a screen of page elements (`web-page-seam.md`) needs
no engine to be drawn. With `createPlayer`'s `early`, or the page's
`<meta name="nsh-early" content="shell,sidebar" data-on>`, the app runs at
once and the engine joins it later. The address's `page-dom` decides for one
load. Without either, start-up is what it was.

`browser/early.js` stands between the app and the missing engine:

- What the app asks of the engine waits in a journal and is done in the same
  order, under the same owners, once the engine is there. Views made meanwhile
  have ids below zero and stay the same objects.
- A native export is a stand-in. A call that gives a promise waits in the
  journal. One that has to answer at once gets the app's own answer
  (`__nsh_start.answers`) or is refused by its name.
- A component of the engine is drawn when the engine is there.
- `seam.hold` puts the page's element into the player's root at once. The
  engine's view comes over it later and lets the pointer through, as do its
  children that are `box-none`, so the element never moves in the document.
- Environment and theme tokens come from the page.
- A key pressed with Ctrl or Meta, or a function key, waits and is matched to
  the app's shortcuts once the engine is there. A click or a blurred window
  drops it, so nothing opens over what the reader does by then. The browser's
  default stays, for nothing here knows yet which keys are bound.

An op that needs an answer the page has not got throws, and names itself.

Tests: `browser/early.test.mjs`.

Drop this patch together with `web-page-seam.patch`.
