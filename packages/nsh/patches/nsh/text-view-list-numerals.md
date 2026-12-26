# Number and space nested lists as a browser page does

`TextView` numbered every ordered list `1.`, whatever its depth, and left
4 px between a tight item's text and the list nested in it.

- A numbered list inside another one counts `a.`, `b.`, and deeper ones `i.`,
  `ii.`. Bulleted lists between them do not count. A number without letters,
  such as 0, stays decimal. A terminal and Markdown output stay decimal too.
- In a tight item followed only by nested lists there is no gap. Loose items,
  and tight ones with other blocks such as code, keep theirs.
- A copy takes markers of up to 4 characters. It now takes longer Roman
  numerals, such as `viii.`, and reading a selection back leaves out
  letters and Roman numerals as it did numbers.

`looseList` and `looseListItemContent` are new parts for a list whose items
are separated by blank lines, applied after the ordinary ones. A page's
stylesheet spaces such items as paragraphs. Without classes or styles for them
nothing changes.
