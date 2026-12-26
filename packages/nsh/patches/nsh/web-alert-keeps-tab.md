# web: Tab stays in an alert

`AlertDialog` makes everything under it inert, but Tab past its last button (Shift+Tab before its first) left the page for the browser's own controls. The next Tab came back to the first button. A browser's `confirm()`, a web page's alert dialog and NSH's own `Dialog` keep Tab inside.

`trapTab` skipped alerts. It now takes the newest alert before the newest modal and wraps the focus around in it the same way.

Run `node --test crates/nsh-platform-web/web/nsh.test.mjs` on the materialized engine ("Tab stays in the newest alert, over a modal too").
