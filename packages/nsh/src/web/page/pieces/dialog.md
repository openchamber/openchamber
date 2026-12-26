# Dialogs

`components/dialog.ts` draws `Dialog` of `nsh/base` in a page. App code stays as it is: `ui/dialog`, the phone's bottom sheets and its full-screen pages are all this `Dialog`. A dialog is drawn by the page when the surface that opens it is.

- The frame is a `modal` view of the engine, so what orders modals stays in one place: which is on top, what is inert under it, Escape, Tab, the browser's back button and the focus given back on close. Page dialogs and the engine's own nest in each other in any order.
- The backdrop and the popup are elements in a page root (`kit.root()`) held in that modal. The modal is also the `PageHost` of what is inside, so an editor, a terminal or an engine dialog opened there is attached to it. Popovers, menus and tooltips find it as the nearest `.nsh-modal` and need nothing else.
- The page moves the dialog, not the engine. `seam.modal` (patch `web-page-modal.patch`) tells when the modal stands in the page and asks how long the way out takes. The engine takes the modal away after that time. With `animation="none"`, parts with a transition of their own leave to the place they came from, as on the engine's path. That is how the bottom sheets leave.
- The app's desktop dialog also grows from 98% (`ui/dialog/growth.ts`). In a page its box has the class `pg-d-grows` and `@starting-style` starts the growth with the fade; on the engine's path the app waits for a frame or two instead.
- The content's owner is disposed at once on close, and its elements stay until the way out ends. Text, fields and pictures therefore stay visible while the dialog fades.
- `onOpen` comes after the way in, `onClose` after the way out. Both also come when the way is cut short.
- `closeOnSwipe` does nothing on the web, on either path. React's dialogs have no such swipe.

`tools/nsh-lab/loop/scenarios/page-dialog.mjs` tries all of this in Chrome, and `dialog-growth.mjs` plays the growth of a real dialog against React.
