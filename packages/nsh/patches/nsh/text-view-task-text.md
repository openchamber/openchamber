# Style the first paragraph of a task item

A browser draws a task's checkbox inside the item's first line, over the
list's indent. The first line then starts after the box, and the item's
other blocks start at the indent. `TextView` could place the box over the
indent (`taskMarker`), but had no part for that first line alone.

`unorderedTaskText` and `orderedTaskText` apply to the first paragraph of a
task item, after `paragraph`. There are two because bulleted and numbered
lists can have different indents. Without classes or styles for them nothing
changes. An item that starts with another block or with an image takes
neither, and neither does a terminal.
