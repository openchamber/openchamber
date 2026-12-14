# TextView keeps inline padding with its text

Horizontal span padding is drawn as a zero-height attachment. Web treated it
as an inline object and allowed a break on either side, leaving a chip fragment
at the end of one line or the start of the next. Windows and Android also had
no distinction between that padding and ordinary inline objects. Linux and
CoreText already had platform rules, inferred from the style beside the inset.

The core records which edge each inset belongs to when it collects the span.
The padding keeps its advance, background, and UTF-16 offset. It carries a
one-sided no-break constraint, so a wrapped chip may still split between
grapheme clusters when its content is wider than a line. Real inline views
keep their existing break opportunities.

Web applies the constraint to normal and emergency breaks and counts the
insets when deciding which words need cluster wrapping. Linux uses Pango's
no-break ranges, Windows sets the inline object's break conditions, and Apple
and Android use the line-break classes of fullwidth brackets for the invisible
insets. Android reflows the affected line if Minikin's emergency wrap
separates an inset from its glyph. An edge cluster wider than the container
stays together and overflows. Android keeps source offsets and excludes the
synthetic brackets from copy and accessibility.

The Web line-break regression covers a chip that moves to the next line, a
line narrower than an inset and its glyph, and an oversized chip that splits
with its padding on the first and last fragments. The Android instrumentation
checks normal wrapping and copying, and a container narrower than one glyph
with both insets, at the start of the text and after preceding punctuation.
