# macOS: A chip keeps its room, and each line reads as its words do

A pasted file's chip was drawn over the words after it. Its room is a kern in the text storage (`macos-input-decorations-textkit2`). When a multiline input took the focus, `style_editor` wrote the input's own letter spacing over the whole storage and nothing put the kern back. JS's next list was usually the same one, which the core does not send again. The words then stood under the chip in any script. Taking the focus now shows the decorations again.

Measured on macOS with a small AppKit program, 154 cases: a kern on the last letter but one leaves the chip its full room beside Arabic, Hebrew and Latin words, at a line's start, middle, end and wrap. So where the kern stands did not need to change.

A line took its direction from its first letter, and that can be the hidden text under a chip: an Arabic prompt after a file read from the left. Now each line of a multiline input has the direction of most of its words, a tie right to left, without counting inline code and addresses (`line_runs`). A line without words is left to right. This is the web's rule (`web-field-direction.md`), and an app that sets `writingDirection` still has its way. Alignments `start` and `end` follow the line. The sides are set again after each edit, a value from JS, a new style and the end of a composition, never on marked text.

A chip goes the way of its line: with a line from the right its icon and label start at its right side. One with `ltr` does not turn.

A single-line field still goes by its first letter. `ltr` on ranges other than chips has no effect here.

Run `loop engine-test nsh-core --features shader,declarations --lib input_decorations`. The drawing itself needs a Mac: paste a file, click elsewhere, click into the field and type.
