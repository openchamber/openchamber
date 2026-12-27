# macOS: The whole caret of a multiline input shows, as tall as the app says

AppKit centers its 2 pt caret on the edge of the text. The text started and ended at the edges of its scroll view, which cuts off what is past it, so at the start of a line, and at the right edge of a line written from right to left, half of the caret showed.

The scroll view is now 1 pt wider at each side, and the text view's inset is 1 pt there. The text stays where it was, and so does the scroll bar. Decorations measure the text's width without the inset.

`caretScale` makes AppKit's caret taller around its middle, as CSS's `scaleY` does. The composer sets it to 1.15, as React's `composer/editor/theme.ts` does. AppKit puts the frame of its `NSTextInsertionIndicator` back each time it places the caret, so the text view observes that frame and sets its own at once, on whole pixels. The caret's rectangle that the app hears of stays the line's. Only macOS takes the property: elsewhere it does nothing. macOS before 14 has no such view and keeps its caret's height.

The core's test covers the property. How the caret looks only a Mac shows: put it at the start of a line, at the right edge of an Arabic line and after typed text, and count its pixels.
