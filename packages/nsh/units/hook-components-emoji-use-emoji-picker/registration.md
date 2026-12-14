# Native textarea emoji picker

`useEmojiPicker` lives at `packages/nsh/src/ported/components/emoji/useEmojiPicker.tsx`. It keeps the field reference and enabled flag, with a native input ref instead of an HTML textarea. NSH inputs expose events in their props, so the hook returns `{ input, picker }`: compose `input` with the editor's event handlers and mount `{picker}` next to the input. The hook can run directly in an NSH component. A controlled field supplies `value` and may supply `replaceRange`; by default the hook uses the input ref's selection and insertion operations.

The native emoji table is the one already used by the NSH composer. The colon query requires a typed token of at least two name characters after whitespace or at the beginning. No match leaves field keys alone, while a shown list consumes Up, Down, Return, Tab and Escape only while its field is focused and not composing. `onPaste` suppresses opening, and selection changes can update or close an open picker but cannot open one by themselves. A field with a custom drop path should report it as a non-typed insertion to the picker. The native overlay uses the current caret bounds and safe-area placement rather than a DOM portal and start-of-token mirror. Option selection replaces only `:query` with the emoji and a space.

Callers: `textarea`, `knowledge-composer`, `memory-section`, `commit-input`, `form-field-control` and `chat-quote-mark-popover`. The textarea owns the integration for callers that already use that primitive. Keep separate picker focus when mounting more than one field.

`useEmojiPicker.test.tsx` maps to the native tests for `:tada:`, exact replacement and submission count, no-result Return, and Escape that closes only the picker. Paste and a disabled picker are covered separately.
