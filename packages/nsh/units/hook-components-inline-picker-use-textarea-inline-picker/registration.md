# Textarea inline picker

Use the port under `useHook` from the shared multiline input, `useEmojiPicker`, or `InlineCommentInput`. Feed the edited value, UTF-16 selection, and origin from the native field. NSH gives paste before its change event; the input owner associates that paste with the ensuing edit. A typed-only picker opens for typing and IME edits, but not paste or drop, and can stay open while the selection is a caret and its trigger still matches. Feed selection and `onCaretMove.pageBounds`, and close on blur.

Use the returned descriptor to mount an NSH overlay in the input's modal/surface, call its picker's `render` with `setList`, `match.query`, `close`, and `write`, and preserve input focus during presses. The mounted input uses the returned `captureKeys` only while the list has results and composition is inactive; pass composition state to `handleKeyDown` as well. Replacement uses native `focus`, `setSelection`, and `insertText` so it is a single native edit.

Pending parity: NSH supplies bounds for the current caret, not earlier character positions. The owner must provide an earlier-position anchor to match the React popup when a query wraps or moves far from its trigger; this port returns the current caret anchor. There is no direct React test for this binding.
