# Keep a list's number on one line whatever its length

`TextView` drew an ordered list's number in a box 45 pt wide, or as wide as an
app's `listMarker` part made it. A number that did not fit broke: "186." showed
"18" with "6." below it, over the number of the next item. The box
did not grow with the text, so at 21 pt that began at four digits.

The number is now as wide as its text and never breaks. It still ends at the
item's start, so a longer one reaches further out and the content stays in
line, as a browser's `::marker` does. In right-to-left items it grows to the
right. Bullets, task boxes and terminals are unchanged.
