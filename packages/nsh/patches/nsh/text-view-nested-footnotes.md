# Number the footnotes of a disclosure with the document's

With the option `disclosures` the body of `<details>` is Markdown of its own,
and so is a quote that holds one. Its footnotes started at 1 again and their
text stood without a number at the end of the body. React's `remarkDisclosures`
puts the body into the reply's tree, so its footnotes are numbered through the
whole reply and stand at the reply's end.

The body now goes on with the document's footnote numbers, and what it defines
is kept until the document's footnotes are read. The first definition of a name
wins, wherever it is. A growing text whose disclosure may define a footnote is
read whole, as one that defines a footnote elsewhere already was.

The text of such a note may refer to a footnote or a link defined elsewhere in
the reply. It is then read again after stubs of the definitions it lacks.
