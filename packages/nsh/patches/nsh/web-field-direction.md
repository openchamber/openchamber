# Web: a field reads as its text does

A field was laid out in the page's direction whatever was typed into it: an Arabic prompt in an English interface stood at the left with its words in the wrong order around a file name, and an English one in an Arabic interface the other way round.

- An `input` or `textarea` that holds text takes the direction of its first letter, a textarea line by line (`unicode-bidi: plaintext`). An empty one keeps the page's direction, where its placeholder stands.
- An inline editor (`web-input-decorations.md`) gives each line the direction of most of its words, a tie right to left, without counting inline code and addresses. A line without words is left to right. While all lines read one way, the field has that direction. Otherwise `plaintext` goes by each line's first letter, and only a line that most of its words send the other way gets an element with a direction mark in its `::before`, so the value, the clipboard and Undo stay free of it.
- A decoration with `ltr` reads left to right apart from the text around it: code, a path, a chip. Adjoining ones share one element, a line at a time.
- `writingDirection` on the input still wins. Alignments `start` and `end` follow the text, those that name a side do not.
- `onCaretMove` reports the caret on the side where the text goes on.

Text without right-to-left letters gets no elements of its own. macOS follows the same rule for multiline inputs (`macos-input-line-direction.md`), where `ltr` matters only for chips. The other native platforms do not read `ltr`, `InputConfig::direction_set` or `InputConfig::logical_align` and keep the layout's direction.

Run `node --test crates/nsh-platform-web/web/inline-input-browser.test.mjs` on the materialized engine ("each line reads from the side of most of its words").
