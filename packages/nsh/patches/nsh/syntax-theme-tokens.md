# base: Take syntax highlighting colors from the theme

`TextView` code blocks, `Editor` and `DiffView` color highlighted code with Allsum's reading palette, fixed in `Token::style`. An app with its own syntax colors can't use them: a theme that sets `syntax-keyword` still gets Allsum's purple.

`Token::style` now reads `syntax-comment`, `syntax-keyword`, `syntax-string`, `syntax-number`, `syntax-title`, `syntax-attr`, `syntax-built` and `syntax-deletion` from the theme and falls back to the current palette for any it doesn't set, so apps without these tokens look the same. The lookup happens where the spans are made, inside the reactive graph like the other `theme()` reads, so a theme change reaches code highlighted after it.

Kinds and fallbacks are unchanged; `Operator` and `Storage` still settle to keyword or built-in by their text.
