# Editor aids the Files editor needs

The editing aids of React's CodeMirror editor that the native `Editor` lacked. Each is off until its prop is set, except for what the last section names.

- `highlightOccurrences` marks the other places of the selected text, or of the word at the caret, in the same case. A word counts only as a whole word. Only the rows around the view are searched, without what a fold hides, and over 100 places in view none show. A selection between 2 and 200 characters is looked for.
- `stickyScopes` keeps the first lines of the scopes around the top of the view over the text, the three innermost at most. The app gives the scopes: the engine's highlighter keeps no syntax tree. Their text has no syntax colors, as in React.
- `changeGutterPresses` lets the Git change lane take presses, reported by `onChangeGutterPress`, and shows the hand over its marks. An empty `before` mark in that lane draws as a triangle pointing at the text instead of a line across it. Nothing in the app sets it yet: the Git changes in the Files editor will, with `before` marks, so neither shows until then.
- `altBlockSelection` swaps the pointer's modifiers to CodeMirror's: an Alt-drag selects a block and a Mod-click adds or removes a caret.
- The `unmatchedBracket` part draws a bracket at the caret that has no partner. It has no look of its own. Nothing is drawn where the partner may lie past the search's limit or where the highlighter has not been yet.

Every editor gets these:

- Brackets at the caret pair up only with brackets of their own kind: those in code, in strings or in comments, by the highlighter's tokens. An app's highlighter (`set_code_syntax`) says which of its kinds are text through `CodeSyntax::text`. The one before the caret goes first, as in CodeMirror. A regular expression counts as a string. In a language without a highlighter all brackets are code. The command that jumps to the matching bracket still counts every bracket.
- In a browser on a Mac the link to a definition follows Command, not Control.

Unit tests are in `occurrences.rs`, `sticky.rs`, `movement.rs` and `state.rs`.
