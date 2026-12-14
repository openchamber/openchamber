# base: A `TextView` marks a search's matches

A browser's find, and the CSS highlights an app paints with `CSS.highlights`, mark ranges of the page's text without changing its layout. A `TextView` has no way to mark text it shows: the document is the app's Markdown, and a mark in it would change what is copied.

- `search={{ terms, current }}` marks every match of the terms (matched without regard to case, in each run of text, inline code, key and code block on its own) as the `searchMatch` part, by default on the theme's primary at 30%. `current`, counted from 0 in reading order (the footnotes' after the blocks'), is the `searchMatchCurrent` part, by default on the primary in its foreground. Matches are spans of the text, so copies and screen readers read the same text and lines break where they did; in highlighted code, a match keeps the code's colors, the current one takes the mark's. Custom nodes the app or a plugin shows, formulas and images are not searched, nor is a terminal's view.
- `onSearchMatchLayout({ top, height })` reports where the current match's line is in the view, once it is laid out and each time it moves there, so an app can scroll to it. The text that holds the current match is made anew when it becomes the current one: a text only tinted anew is not laid out again, and tells nothing.
- `TextViewSearch::matches(&document)` (Rust) counts a document's matches as a view of it numbers them, without the view, so an app that shows several views can place a match counted across them.

While a search is on, a long list is made whole, and a streaming view's table and code block are made whole on each change, as they are without streaming.
