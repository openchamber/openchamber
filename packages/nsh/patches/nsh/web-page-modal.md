# A dialog opened from page DOM is drawn by the page

`Dialog` of `nsh/base` never asked the page layer (`web-page-seam.md`). In a
part of the app that the layer draws, its views were elements of the page, and
the first call into the engine with one failed ("not a node"). The error took
the whole window down.

`Dialog` is now asked of the layer like the engine's other components. The
layer keeps a modal of the engine as the frame of its dialog, because the
engine already orders modals: which one is on top, what lies under it and is
inert, Escape, Tab, the browser's back button and the focus given back on
close. What stands in that modal is the page's.

- `seam.modal(node, { ask, present, leave })`: `ask` hears that the user wants
  to close modal `node`, `present` that it stands in the page. `leave` starts
  its way out and gives the milliseconds it takes. The modal stays in the page
  for that long and is no longer the top one from the start.
- `seam.insideModal(node, render)`: what `render` makes reads the safe-area
  insets of modal `node`, as in the engine's `Dialog`.

A modal without these hooks, and an app without a layer, behave as before.

Tested: `web/nsh.test.mjs` ("a modal the page draws is told when it stands in
the page ...") and `tools/nsh-lab/loop/scenarios/page-dialog.mjs`. The app's
half is `packages/nsh/src/web/page/components/dialog.ts`.

Drop this patch together with `web-page-seam.patch`.
