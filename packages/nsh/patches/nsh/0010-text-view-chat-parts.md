# base: Parts for code block actions, list item kinds and strong text in quotes; right-to-left list items; a word floor for table columns

A chat that draws Markdown the way a web app's stylesheet does can't reach three things through `TextView` parts: the code block's action buttons (their 6 pt radius is fixed), a different indent for bulleted and numbered lists (`listItem` covers both), and strong text inside a quotation (`strong` sets one color everywhere, while a stylesheet keeps the quote's color there). A list item whose text is Arabic or Hebrew also keeps its indent and marker on the left, where a browser lays out a `dir="auto"` item from the right.

- Part `codeBlockAction`: each code block action button, after its own styles.
- Parts `orderedListItem` and `unorderedListItem`: each item's row, after `listItem`.
- Part `blockquoteStrong`: strong text inside a quotation, after `strong`.
- An item whose first letter is in a right-to-left script (Hebrew, Arabic, Syriac, Thaana, N'Ko, Samaritan, Mandaic and their presentation forms) lays its row out right to left: its indent and marker go to the right. A terminal's items are unchanged.

- `tableWordFloor` (off by default): a wrapping table's column shrinks no further than its widest word plus the cells' padding, as a browser's automatic table layout does, instead of about half its content and at least 10 rems. A table that takes its content's width then gets each column at its widest cell, as a browser sizes it.

Without styles for the new parts and with `tableWordFloor` off, nothing looks different except right-to-left items.
