# Windows: Draw an input's decorations

Follows `0005-input-decorations-core.md`. Not upstream yet.

On Windows an input got its decorations and drew the text without them. A multiline input now draws them around RichEdit, which keeps the text, its undo and its input methods. The code is in `text_input/decorations.rs`.

- **Styles** are character formats set through RichEdit's object model, with its undo suspended and nothing selected.
- **Fills** are drawn by the field under the text, **labels and icons** over it. So a selection of an opaque color leaves a chip's label in sight.
- **A chip's room.** RichEdit cannot replace a range's glyphs. A chip's text is made as small as it gets, and the spacing after its last character makes the room.
- **Atomic ranges.** A caret or a selection that lands inside a chip moves off it, once a drag is over. Backspace or Delete beside a chip selects it first, so one undo brings it back. Ctrl+Backspace selects the word first, which then takes all of a chip it cuts.
- **Typed text** inherits the format before the caret, which beside a chip is next to nothing. What an edit put in, and the caret itself, get the input's format again.
- **Input methods.** Nothing is formatted during a composition. A list that comes meanwhile waits for its end.
- **The pointer.** An input is no hosted item to the pointer, so the hover and the hand are asked of it in `input.rs`. A press goes to RichEdit as before.
- **`app.compose`** asks the window's input method to compose (`ImmSetCompositionStringW`), and says so when none does: a test needs Microsoft Pinyin or the Japanese IME chosen.

`hidden` ranges keep their room but show their text: RichEdit's colors have no alpha. The composer uses none.

## Tests

`text_input::decorations::tests`, in the crate: `cargo test --lib text_input::decorations::` on Windows.

## What to verify

Nothing of this ran, and these are RichEdit's to answer:

- `ITextRange::GetPoint` with `tomClientCoord` in a windowless control, on which every fill's place depends. Without it the field converts from the screen, which loses precision in a zoomed view.
- The size of text that takes no room: GDI may take one under a pixel for its default size. `InputState::shrink` measures and takes the next size then.
- That setting a range's format to the input's own lets a later change of the input's font reach it.
- That a line of only a chip has its baseline where other lines do.
- An edit made by an input method alone (reconversion, dictation's "delete that") can cut a chip: it turns back into text then.
- Microsoft Pinyin, the Japanese IME, dictation (Win+H) and the emoji panel (Win+.) beside a chip, by hand.
