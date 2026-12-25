# macOS: Keep a multiline input on TextKit 2, so its decorations show

`macos-input-text-like-texts` overrode `drawRect:` on the multiline input's text view. AppKit gives an `NSTextView` subclass that overrides `drawRect:` TextKit 1: its `textLayoutManager` is nil from the start. The colours, fills, labels and hidden text of `InputDecoration` are drawn with TextKit 2 only (`text_decorations`), so the composer kept the room of an attachment label and showed nothing in it.

The patch takes the override off the text view. The input's delegate is now also the layout manager's, and gives it a text fragment that draws in the same graphics state (`draw_like_texts`). Placeholders and single-line fields keep their overrides.

Measured on macOS 27.2.1 with small programs: an `NSTextView` subclass with `drawRect:` has no `textLayoutManager`, one with `drawViewBackgroundInRect:` has it. The same 14 pt line drawn by a plain `NSTextView` has 1.18 times the ink it has through such a fragment.

TextKit 2 draws each paragraph in a view of its own, and that shows faults TextKit 1 hid. A new list lays the viewport out again: before, a paragraph that nobody edited kept the colours of the old one. The validator that sets the colours is installed on every new layout manager, not once per input, because an input that changes between one line and several gets a new text view.

The room of a chip's label is now the kern of the last letter but one of the text it covers, not of the last. A space is passed over, because it can hang past the line's edge with its kern and then the chip does not wrap. TextKit 2 leaves a line's last kern out of the insertion point, so after a pasted file the caret stood before its label. With a space after the label it stood in the label's middle. Measured with a kern of 100 pt on a five-letter text: the caret after it was at 0 pt at the end of a line and at 50 pt before a space, and is at 100 pt in both places with the kern one letter earlier.

The native check `caret_report` fails without this patch ("no TextKit 2 insertion-point truth") and passes with it.

TextKit 2 paints the selection in a view between the text view's background and its paragraphs. A chip drawn in the background disappeared under it, so each text fragment draws the chips of its own paragraph and the background keeps the other fills. A chip is drawn once, in the widest frame of its range: TextKit 2 can give a line's last range twice, and the second fill dimmed the label.
