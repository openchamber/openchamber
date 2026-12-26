# A page can hear the browser's Back without taking Escape

The web player keeps a history entry per open dialog, and one for the app
while it listens to Back. The phone's Sessions sheet is a view, not a dialog,
so it had no entry, and Back left the chat with the sheet still open.

Neither of the engine's own ways fits. `BackHandler.on` does not exist in the
browser runtime. An `Overlay` with `onCancel` holds an entry, but it also takes
Escape before every key binding and field under it: Escape in the sheet's
search closed the sheet instead of clearing the text.

- `seam.back(listener)`: holds the app's one entry until the returned function
  is called. `listener` hears the browser's Back when no dialog is open and no
  overlay takes it. It never hears Escape.

An app that does not call it behaves as before, except for two fixes of the
same path:

- With a menu open in a dialog, the browser's Back went to the dialog. It now
  goes to the root first when the root listens. The core has the root listen
  under a dialog only for an overlay above it, and sends the dialog the Back
  that no overlay takes. An app with `BackHandler` listeners of its own would
  hear them before the dialog; this app has none on the web.
- A jump back to an entry of an earlier page load counts as the browser's Back
  too, so it closes what `seam.back` listens for.

Tested: `web/nsh.test.mjs` ("a page that hears the browser's back has an entry
for it, and Escape does not reach it", "the browser's back closes a menu above a
dialog before the dialog"). The app's half is
`packages/nsh/src/mobile/browser-back.ts`.

Drop this patch when the browser runtime has `BackHandler.on`, or together with
`web-page-seam.patch`.
