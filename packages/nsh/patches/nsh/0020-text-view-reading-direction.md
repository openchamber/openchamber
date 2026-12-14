# base: A text view's blocks read in their own direction

A `TextView` in a right-to-left interface aligns every block to the right, English and Cyrillic included, and a list's markers stay on the left whatever the direction (`right` is a side, not an end), so they sit across the view from their text. A browser page that gives each block its direction (`dir`) keeps each one, with its marker and indent, on the side it reads from.

- A paragraph, heading, list item or quotation takes the direction most of its own words run in, a tie right to left. Inline code and URLs do not count, and a nested list or quotation counts apart. A paragraph or heading without letters reads left to right; an item or quotation without letters keeps the direction around it.
- A list whose items all read one way takes that direction.
- A list marker sits before its item's start, and a quotation's bar at its start.
- A table takes the direction of its cells' words and sits at that side of the view; a cell takes its first letter's.
- Code blocks and display formulas are left to right.
- `Styled` gains `inset_start`, `inset_end` and `text_end`, the logical sides of `left`, `right` and `text_right`.

This replaces the rule for items that start in a right-to-left script. Explicit alignment (`<p align>`, a table column's) stays physical. A terminal's documents are unchanged.
