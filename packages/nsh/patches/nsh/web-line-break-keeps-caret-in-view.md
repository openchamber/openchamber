# web-line-break-keeps-caret-in-view

A line break at the end of a full multi-line field scrolls to the empty line it made, so the caret stays in view. The browser scrolls before the field has the filler that gives an empty last line its height, and stopped one line short: the caret was hidden until the next letter.

Only a caret at the very end after a line break moves the field. Every other edit keeps the browser's own scrolling.
