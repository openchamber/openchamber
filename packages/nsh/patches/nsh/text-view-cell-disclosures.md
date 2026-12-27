# Read disclosures in table cells

React folds a `<details>` with a `<summary>` in a table cell. A cell of
TextView held inline content only, so with `disclosures` the tags showed as
text. A cell now has `children` beside `content`: the text before its first
disclosure stays the content, the disclosure and what follows are blocks,
drawn, selected, searched and copied with the cell. A disclosure without a
closing tag ends with its cell. Cells without one are unchanged.
