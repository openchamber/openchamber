# Selection comment dictation

`src/ported/hooks/useSelectionCommentDictation.ts` preserves `useSelectionCommentDictation` and `useSelectionCommentEditor`. Call both under `useHook`. The selection menu supplies a stable `isRowDetached` callback backed by the transcript row owner instead of reading `HTMLElement.isConnected`. The callback must report whether the departing row was removed when the menu's passive cleanup runs. Closing a live menu always ends its scope; only removal of a row with a held key leaves the scope for handoff.

The menu, editor, and handoff must share one registry. Pass its stable `SelectionCommentDictation` implementation to both hooks. The original registry still needs a native owner because it imports the field dictation service; the adapter must preserve buffered delivery and release on attach. Text uses the existing `appendInlineText` behavior, including consecutive buffered segments before the editor rerenders.

Callers: ports of `components/chat/message/TextSelectionMenu.tsx` and `components/chat/message/SelectionCommentInput.tsx`. No direct React hook test file exists.
