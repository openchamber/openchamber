# useMessageSelectionClicks

`src/ported/components/chat/messageSelection/useMessageSelectionClicks.ts` is the native equivalent for `components/chat/column/ChatViewport.tsx` (`chat-viewport`). `chat-message` and `user-message` attach prompt/answer unit keys to their native press targets in place of the DOM attribute. `MESSAGE_SELECT_UNIT_ATTRIBUTE` stays exported for callers that import the identifier.

Pass the current native unit key and the press's Shift modifier to `onClickCapture`. When it returns true, the press belongs to message selection: the host must suppress the nested link, code button or other child action. With no matching selection session or unit key, the ordinary child behavior proceeds. Keep real checkboxes for keyboard selection.

The host supplies the session selection actor and `readLoadedUnitKeys`, which returns the existing `listSelectableUnits(records)` order from the loaded session records, not the list of mounted views. Shift must therefore include selectable units that are offscreen or folded. With no loaded records or directory, the store receives an empty ordering and keeps its original fallback. There is no React test for this hook; the native tests cover plain clicks, unmarked children and Shift range arguments.
