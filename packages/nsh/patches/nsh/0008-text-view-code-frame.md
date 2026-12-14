# base: A code block header, line numbers and cell roles in a text view

A `TextView`'s code block floats its actions over the top right corner and shows them while a pointer hovers. It has no row for its language, can't number its lines, and wraps only when the document says so. A chat that draws code the way web apps do (a header with the language and always-visible actions, a column of line numbers, one wrap setting for every block) can't get there through parts. Table cells also had no accessibility roles, so screen readers saw a table as loose text.

This adds three props, all off by default:

- `codeBlockHeader`: a row across the block's top, with the language at its start (part `codeBlockLanguage`) and the actions at its end, always shown. The row is the existing `codeBlockHeader` part.
- `codeBlockLineNumbers`: a column before the code (part `codeBlockLineNumbers`), each number (part `codeBlockLineNumber`) beside the first row of its line. Positions come from the code text's own layout, so wrapped lines keep their numbers in place and the code text and its spans stay one text.
- `codeBlockWrap`: every block wraps long lines, as one the document marks `wrap` does.

Table cells now have the `cell` role and header cells `columnheader`, each named by its text.
