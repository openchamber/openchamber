# web-app-focus-keeps-showing

On the web, a focus that the app moves (`focus()`, a menu row under the pointer, a popup giving the focus back) shows if the focus before it showed, as CSS's `:focus-visible` does in a browser.

The core decided by the last input alone. After Escape closed a menu, its button showed the focus. A click then opened the menu again, and the browser still counts the rows under the mouse as `:focus-visible`, while NSH's rows were not.

What stays:

- A press that moves the focus or takes it away starts over: nothing shows until a key is typed.
- A `focus()` while a press is down (`onPressDown`) is the press's own and does not show. The page tells the core of every press for this, not only of the first after a key.
- A press ends with its release, or with the next key or the window losing the focus when the release never comes.
- A field that edits always shows its focus, but passes that on only once something is typed in it. A row under the mouse in a menu whose search field was just focused gets no keyboard highlight, unless the button that opened the menu showed its focus: the page focuses an `autoFocus` field itself, and that counts as the app's move too.
- A dialog that opens takes the focus off its button. That counts as the app's move, with or without the dialog's `autoFocus`, so a control the app focuses in a dialog opened from a button whose focus shows also shows it. The Rust test covers this; no dialog of the app was found that shows the difference.
- Other platforms decide by the last input, as before.

Run `loop engine-test nsh-core --features shader,declarations --lib focus`.
