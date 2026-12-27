# Open a context menu at the middle of the control for the Menu key

The Menu key opened a menu at the bottom-start corner of the control with the
focus, like Shift+F10. Chromium itself asks at the middle of that control, so
a page drawn by React opens its menu there: for a chat's row, half a row
higher and further along the line.

In a browser the Menu key now asks at the middle. Shift+F10, and a request
that names no pointer and no key, keep the corner. The native backends keep
the corner for both keys.

`node --test crates/nsh-platform-web/web/nsh.test.mjs` checks both keys in
both directions.
