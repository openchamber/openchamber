# Draw `$$x$$` within a text on a line of its own

Markdown that writes a formula with two dollars asks for a display formula,
also in a sentence: KaTeX behind remark-math centers it on a line of its own
between the words. The parser read `$$x$$`, `$x$` and `\(x\)` as the same
inline formula.

An inline `math` now has `display: true` when it was written with two dollars.
`TextView` cuts the text of a paragraph, a heading or a table's cell there and
draws the formula as it draws a `$$` block, an em from the words. Bold or
linked text goes on after it. A Markdown copy keeps the two dollars. A
terminal, a disclosure's summary and an app's custom nodes keep the formula in
the text.

`\(…\)` was rewritten to `$$…$$` before parsing, so it takes a run of five
dollars now, which nobody writes. If a formula goes on over lines, dollars at
the start of a line could open a `$$` fence and take everything after it into
the formula, so it is put on one line now. Formulas that touch, such as
`\(a\)\(b\)`, get a word joiner between them, or their dollars would run
together.
