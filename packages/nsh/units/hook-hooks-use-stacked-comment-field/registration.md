# Stacked comment field

`src/ported/hooks/useStackedCommentField.ts` ports both exports from
`packages/ui/src/hooks/useStackedCommentField.ts`. Call the hook under `useHook`.
Supply the field's resolved line height in points and pass the returned
`onContentSizeChange` to the multiline native input. The input reports the text
height without the DOM element, computed styles, or resize observer. Once stacked,
the field stays stacked until it has no text, even when the wider field fits on
one line again.

`commentSendRow` still names the row for each combination of stacking and
dictation. The callers are `selection-comment-input`, `chat-quote-mark-popover`,
and the `useQuoteCommentEditor` hook. No React test directly exercises these
exports.
