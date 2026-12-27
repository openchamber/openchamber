# base: A `TextView` marks ranges the app names

A page marks a range of its text with `CSS.highlights`, and asks the range where it is. A `TextView` marks only a search's matches, which are found by their words: an app that keeps a place in the text, such as a comment's quote, can neither show it nor tell whether the pointer is on it.

- `highlights={[{ id, start, end, current }]}` marks each range as the `rangeHighlight` part, by default on the theme's primary at 30%, and a `current` one as `rangeHighlightCurrent`, by default at 50%. As a search's matches, they are spans of the text: copies, screen readers and line breaks stay as they were.
- `start` and `end` are UTF-16 units in the view's texts one after another in reading order, footnotes last and nothing between blocks, so one range can go through several blocks. `TextViewHighlight::text(&document)` (Rust) is that text.
- `onHighlightsLayout({ rects })` reports the boxes of the ranges in the view, one for each piece of a line, once they are laid out and each time they move there. A view left without ranges reports nothing more.

A search's match keeps its own look where a range covers it. While ranges are marked, a long list, table or code block is made whole, as during a search. A terminal's view marks none.
