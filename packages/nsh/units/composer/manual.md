# The composer: checks only a person can make

What the tests cannot reach: real input methods (no Japanese or Chinese one is installed on the test machine, and
switching the system's input source would reach the user's own typing), system panels (emoji, dictation), the real
clipboard and Finder drags, and VoiceOver. The tests play the input methods' own calls on the text view instead
(`tests/ui/composer.ime.test.tsx`).

Open the composer in a window of its own:

```sh
cd ~/.openchamber-nsh/worktrees/composer/packages/nsh && ./scripts/nsh run harness/ComposerWindow.tsx
```

The line above the composer says whether an input method is composing; sent messages show above it with their
attachments.

1. **Japanese and Chinese.** Add Japanese (Romaji) and Chinese Pinyin in System Settings > Keyboard > Input
   Sources. Type `nihongo` and `nihao`: the candidate window opens at the caret, Space and the arrows choose,
   Return commits and sends nothing, a second Return sends. Repeat after typing `@` (the file list is open).
2. **Ukrainian and accents.** On Ukrainian-PC type `ґанок, їжак, ще`; on ABC press Option+E then E (é) and hold
   E for the accent menu. Repeat beside an inline chip and check that the candidate or accent panel follows the caret.
3. **Emoji and dictation.** Fn+E (or Control+Command+Space) inserts an emoji at the caret; press Fn twice and
   dictate a sentence into the composer.
4. **Clipboard and Finder.** Paste a screenshot (Control+Shift+Command+4, then Command+V) and a file copied in
   Finder: each becomes an inline chip. Copy the line into TextEdit and check that the chip copies as `[name]`.
   Drag a file from Finder onto the composer: the box
   outlines while the file is over it. Paste 40 lines of text: "Attach as file" turns them into `pasted-context-1.txt`.
5. **VoiceOver.** The field reads its placeholder; with `@` typed, the list's rows read as options. Move across a
   picked mention and an attachment and check what VoiceOver announces.
