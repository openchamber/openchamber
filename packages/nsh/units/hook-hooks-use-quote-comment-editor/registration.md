# Quote comment editor hook

`src/ported/hooks/useQuoteCommentEditor.ts` exports `useQuoteCommentEditor`. The `chat-quote-mark-popover` unit should use it inside `useHook(() => useQuoteCommentEditor(...))` with an NSH multiline `Input` ref.

- Assign the input's ref to `inputRef.current`, pass `value={editor().draft}` and forward `onChange` to `setDraft`. Use `focus()` and `setSelection()` at the start of an edit. Changes to the saved comment do not replace a draft already being edited.
- Pass the input's real `onContentSizeChange` to the hook and apply `editor().height` to the input. The height includes the quote editor's 12 points of vertical padding and is capped at 120. As in `useStackedCommentField`, stacking stays while the draft has text.
- Pass the host's current `dictating` result and `discardFieldDictations` operation for this field. Use `fieldKey` for the dictation control; callers owning a preassigned key can pass it explicitly. No dictation store is copied into the port. Without an adapter the hook reports no dictation.
- There are no adjacent React tests. The native hook fixture asserts caret placement, edit lifetime, cancellation arguments, resize cap and stacking behavior.
