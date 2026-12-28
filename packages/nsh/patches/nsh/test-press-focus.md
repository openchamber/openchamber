# testing: a click gives the focus to the focusable view under it

On macOS and Windows a click moves the keyboard focus to the nearest `focusable` view under it, unless a view that takes presses is nearer. The test host moved the focus to nothing, so a test could not click a chat's text and see where the letters go.

`drag` on a desktop now moves the focus there as the button goes down. `press` is unchanged: it needs a view that takes presses.

The end of a `drag` on a desktop also reports `onMouseUp` to the views around its target, before `onPressUp`, as the desktop hosts do. A release outside the window reports none.

A `drag` on a web view on Windows gives the page the press and takes the focus from the app's views. The views around it hear only the move with the button down, as in the Windows host.

Not modelled: on macOS a field focused while the button is down clears the text selection.

Headless only. Nothing in the app contains it.
