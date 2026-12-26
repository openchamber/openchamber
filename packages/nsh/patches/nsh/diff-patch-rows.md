# base: Give an app the rows a diff view shows of a patch

`patch_rows(patch, layout, inline)` returns what a `DiffView` of a one-file patch shows, as data: the rows in order, each line's number, text and changed words, and the file's path. The view makes its rows from the same functions, so an app that draws them itself pairs lines and marks words as the view does. Nothing else changes.

OpenChamber draws the diffs of its chat as elements of the page (`src/web/page/pieces/chat.md`). `cargo test -p nsh-base --lib diff::patch_rows` checks the rows.

Drop the patch if NSH gets a public way to read a diff's rows.
