# Chat

`<PageRoot surface="chat">` in `src/app/chat/ChatScreen.tsx` holds the transcript and the composer of every chat. The rows, the list and the rules for rows built ahead stay the app's own. `chat/` draws the bodies that come from Rust and stand in the text flow:

- `ToolOutput`, `ToolDiff`, `PatchDiff` and `PartImage` take their content from `ChatPages` (`ext/openchamber-native/src/page_chat.rs`). The engine's views of the same names draw the same data.
- `ChatPages.watchTool` calls once soon after it starts and then after each change of a part. Its first call can bring nothing new.
- Output that grows is appended to its text node, so a selection in it stays. Finished output is drawn once more, with its colors.
- Rust pairs a diff's lines and marks its changed words with the engine's own rules (`patch_rows`, patch `diff-patch-rows`). So the height is known in the first layout, and a row that opens does not jump.
- Side by side, each half is an element of its own in a shared grid, so a selection stays in one half. Lines that only the other half has are one element over all their rows, which keeps the stripes whole.
- `.pg-code` gives an element the code font and the colors of code tokens (`useTokenSheet` in `markdown/token-sheet.ts`).

Check: `tools/nsh-lab/loop/scenarios/page-chat.mjs`.
