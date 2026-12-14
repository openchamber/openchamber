# base: Let apps make ranges of a TextView's code blocks pressable

Builds on [`text-view-inline-code-press.patch`](text-view-inline-code-press.patch) for `onCodePress`.

A chat reply's code blocks name files (`src/app.ts:12` in a stack trace, a path in a shell command), and the app wants the ones that are real files to open on a press, as a web app wraps the confirmed path tokens of its highlighted code in links. A `TextView` draws a code block with its built-in highlighter, and an app that wants anything pressable in it has to draw the whole block itself (`renderCodeBlock`), losing that highlighting unless it brings a highlighter of its own. Nothing lists the document's code blocks for the app to check either.

This adds:

- `codeBlockLinks` (Rust `code_block_links`): entries of `{ code, ranges }`, each naming a block by its code and the UTF-16 ranges that take presses. Each range is one underlined link and keyboard stop that keeps the token colors and search marks inside it. A press on any part reports `onCodePress({ code, modifiers })` with the whole range's text. Ranges out of order, overlapping or off a character boundary are skipped. A block without an entry is made as before.
- `ref.codeBlocks()` (`TextViewApi::code_blocks`): the code of the document's code blocks, each once, in reading order (its footnotes' after its blocks'), blocks nested in lists, quotes, disclosures and custom nodes included; fences an extension turned into custom nodes are not code blocks and are not in it.

The list is read where a code block is made, so a change of it makes again only the rows with code blocks. The engine's token hook and background highlighting both keep the ranges. Streaming blocks on the chunked fast path take ranges once the text settles. Annotated blocks, blocks with a `CodeHighlighter` context or `renderCodeBlock` override, and terminal blocks leave press handling to their own renderer.

Before submitting, verify:

- With `codeBlockLinks: [{ code: "see src/a.ts:3\n", ranges: [{ start: 4, end: 14 }] }]` the block with that code underlines `src/a.ts:3` over its token colors, and a press reports `{ code: "src/a.ts:3", modifiers }` once; the same press with Cmd or Ctrl held reports those modifiers.
- A range across two tokens of different colors keeps both colors and reports the whole range from either piece.
- A range with offsets past a non-ASCII character (`é`, an emoji) lands on the same characters as JS's `slice`.
- `codeBlocks()` lists top-level and nested code blocks once each, and leaves out `mermaid`-style extension fences.
- A block still highlighted later (the built-in highlighter's background path) gets its links again when its colors arrive.
- The pointing hand shows over a range on macOS, Windows, Linux and the web; VoiceOver and TalkBack announce it as a link and activate it.
