# base: let an app's highlighter color code blocks, diffs and editors

Patch: `code-highlighter-hook.patch` (nsh-base 0.9.0).

## Why

An app with a highlighter of its own (the same lexer its web version runs, a tree-sitter set) can reach `TextView` code blocks only through the `CodeHighlighter` context, and `DiffView` and `Editor` only per language through `register_highlighter`, with the eight kinds of `EditorToken` and Allsum's colors. A context highlighter also turns off the streamed code block's parts (`Cx::streaming_code`), so every streamed token makes the whole block's spans again, and a per-language registration cannot take a language the built-in table does not know or a diff's file by its path.

## PR text

**base: `set_code_syntax` lets an app highlight code blocks, diffs and editors**

`set_code_syntax(impl CodeSyntax)` sets, for the process, a highlighter that takes the languages it `handles` from the built-in one everywhere code is highlighted:

- `TextView` code blocks: its tokens come at once, on the same terms as a cached block's, so a streamed block keeps its settled parts. The language is the fence's info string.
- `DiffView` sides and `Editor`s: `language` resolves to it after a highlighter registered for the language and before the built-in one, with the name as given (a language or a file's path). It runs on the editor's pipeline like any `EditorHighlighter`: the whole text in one call, each line given its part.

`CodeSyntax::tokens(language, code)` (a `CodeLanguage`: `Fence { info, streaming }`, a code block's info string and whether its `TextView` is streaming, so an incremental highlighter continues only a block that is being streamed; or `Named`, a `DiffView`'s or `Editor`'s language or file path) returns byte ranges with the app's kind of token (`u8`); `CodeSyntax::style(kind)` styles a kind where spans are made, so `theme()` reads in it follow the theme. Internally a kind is `Token::App(kind)`, so the existing span code, the streamed parts and the diff cells carry it unchanged. Handing out the same `Arc` for the same code lets a view keep what it made of it.

A patch's hunks are now highlighted each on its own, built-in highlighter included: a hunk's lines do not follow the hunk before it in the file, so carrying the syntax state across them colored a hunk by what an earlier one left open (an unclosed string or comment). This is also how @pierre/diffs highlights a patch.

Without `set_code_syntax` nothing else changes.

Used by: OpenChamber's native port, which sets it with `@pierre/highlights`' lexer (the one its web app runs) for chat code blocks, tool output and tool diffs.
