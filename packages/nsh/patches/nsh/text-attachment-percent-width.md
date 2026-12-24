# Cap a view inside text by its percentage maximum width

A view inside text is laid out on its own at its content size, before the text has a width. A percentage `maxWidth` had nothing to be a percentage of, so it did nothing: a chip with `max-w-full` ran past a narrow message.

Such a view now takes its percentage of the text's content width. Text measured at a width counts the view at its capped width, and the view is laid out again at that width once the text has its box, so its own label can shrink and cut with an ellipsis. Max-content and min-content queries still count the content size, as CSS does, so a box shrunk to its text grows back when it gets more room. If the narrower view gets taller, the text is measured again with that height in the same commit.

Views without a percentage maximum and views in no-wrap text keep the old path.

The regressions resize a box around a chip both ways, change the chip's content, remove its maximum, and wrap a chip's content onto a second line.
