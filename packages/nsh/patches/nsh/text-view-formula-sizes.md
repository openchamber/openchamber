# base: Let an app size the formulas of a TextView

`TextView` typeset every formula at its own body size, 16 points per em and 1.1
times that on a line of its own, whatever the app made the text around it. In
a chat with other text sizes a formula came out too small, and one in a heading
was no larger than one in a paragraph.

A Rust view above a `TextView` can now provide `TextViewFormulaSizes`. It is
asked for each formula, given the part whose text it lies in: `Heading1` to
`Heading6`, `TableCell`, or `Paragraph` for the rest. It answers with the points
per em. Without it formulas keep their size.
