# Break long words where React does

The web text engine split a word wider than its row into characters the line may break between as freely as after a space. The word therefore started on the row of the text before it and broke at the row's end. CSS `overflow-wrap: break-word`, which the React app uses, gives such a word a row of its own first and breaks it only there.

A line now breaks inside a wide word only when it has no other opportunity. It then breaks between any two characters, before punctuation too, as Chrome does.

Texts with the `break-all` class had relied on the old behavior. The core now reads `break-all` and `break-normal`, inherits them as CSS's `word-break`, and passes `TextOptions::break_all` to the engine. The web engine then fills each row with part of the next word, whatever the word's width, and keeps the punctuation Chrome keeps. Other engines ignore the option.

`tests/text/lines.rs` compares both modes with rows measured in Chrome. A core test covers the inheritance.

`ApproxTextEngine`, which `nsh test` lays text out with, divides the characters by the width and knows no words, so this patch does not change it.
