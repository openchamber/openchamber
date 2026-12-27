# Windows: Spelling marks words and never rewrites them

Not upstream yet.

An `Input` with `autoCorrect` sets RichEdit's `IMF_SPELLCHECKING`. With a
Ukrainian keyboard RichEdit then also corrects words as they end: `word`,
`windows`, `office` and `xbox` get a capital, `...` becomes one character. An
English keyboard changes nothing. In a prompt the text that was typed is
the text that must be sent.

RichEdit has no option for the marks alone. Without the flag the marks go, also
for a moment. A correction procedure (`EM_SETAUTOCORRECTPROC`) is called and its
answer is not used. Each correction is an undo step of its own though, so
`Editor::send` compares the text before the insertion and undoes the correction,
only while `IMF_SPELLCHECKING` is on.
A line break is inserted after its correction, so both are undone and the break
is made again.

Text suggestions of Windows (`IMF_TKBPREDICTION`) come another way and still
replace a half-typed word when picked. The emoji panel and dictation come that
way too and were not tried.

Redo right after such a word brings the correction back; the next letter clears it.

Proof: `spelling_leaves_typed_words_as_they_are`, run on Windows 11 in the
signed-in desktop session, where it fails without the patch. It returns early
without a Ukrainian keyboard, and over SSH RichEdit corrects nothing.
