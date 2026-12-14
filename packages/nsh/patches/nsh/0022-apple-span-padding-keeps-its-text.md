# macos, ios: a span's padding stays on the line of its text

A styled span with horizontal padding (an inline code chip) is laid out with an empty attachment at each end, whose placeholder is U+FFFC. CoreText breaks a line on either side of it. When a chip started a new line, its left padding stayed at the end of the line before, drawn there as an empty pill in the chip's background. A chip that just filled a line left its right padding at the start of the next one.

The string CoreText lays out now has a full width bracket where the placeholder is: `（` (U+FF08) for the padding before a span's text, `）` (U+FF09) for the padding after it. A line never breaks between a bracket and what it encloses, so the padding goes with its text, as a CSS inline box's does. Outside the bracket it may still break wherever it could beside the placeholder. The padding keeps its run delegate, so its width and extent are the same and the bracket is never drawn. `AttributedText::text` keeps the placeholder, so copies, accessibility and offsets are unchanged.

A no-break space lets CoreText break between the padding and the text, and so does a word joiner. An ASCII bracket also stops the breaks outside it beside a letter, and the text there then breaks inside words.

`AttributedText::span_paddings` tells which side of its span each padding is on, by the styles around it.

Linux has its own fix (`0017-span-padding-keeps-its-text`).
