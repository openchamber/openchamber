# Web: a sheet slides out while only its backdrop fades

On a phone the React app's dialogs are bottom sheets. The sheet slides up from below the window over 200 ms and back down as it closes, opaque all the way, while the backdrop behind it fades over 150 ms. `animation="fade"` fades the whole layer, the sheet with it.

`DialogContent` therefore presents a sheet with `animation="none"` and gives the backdrop and the sheet transitions of their own. That covers the way in. On the way out the app's views are already gone from the engine (see `web-modal-leaves-as-it-came`, which this patch builds on), and a modal without a motion left the page at once.

Now the page keeps such a modal until its parts have left. `op_s` also remembers the class of a view's first look. When a modal with `animation="none"` goes, its backdrop, its popup and the boxes directly inside them return to their first opacity and transform, if they have a transition and look different by then. The modal is removed, and `onDismiss` comes, 100 ms after the longest of these transitions, as with a fade. A sheet that came from its own height below (`translate-y-full`) leaves by the height it has by then, since it may have grown while it was open. A modal whose parts have no such transition still leaves at once, and so does every one with reduced motion.

The way in needed one more change. A transform in percent, such as `translate-y-full`, is resolved against the view's size, so the engine sends the look of a new view twice in one batch: without the transform, then with it. The page took the second for a change and started the transition toward it, and the sheet appeared almost in place. Every look in the batch that made a view now counts as its first.

Tested: `web/nsh.test.mjs` ("the backdrop and sheet of a modal without a motion of its own leave as they came, and it waits for them") and a `loop pair` that opens and closes a sheet at a width of 390.
