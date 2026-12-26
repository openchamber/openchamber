# Draw a code block's header as React does

With `codeBlockHeader`, `TextView` wrote the fence's language as typed and left
the header empty for a fence without one. React's header writes `TS` as `ts`
and names a block without a language `text`. The copy button was drawn dim, like
the one that floats over a block without a header, while React shows the
`file-copy` icon in the text's colour.

Blocks without a header, and the language that highlighting and
`onCodeBlockAction` get, stay as they were.
