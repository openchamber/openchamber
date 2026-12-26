# text-view-code-block-slot-languages

Builds on [`text-view-code-block-slots.patch`](text-view-code-block-slots.patch.md).

`codeBlockSlotLanguages` (Rust `code_block_slot_languages`) names the languages whose code blocks get the content of `renderCodeBlockBeforeActions` and `renderCodeBlockBelow`. Without it every code block makes the views that hold both slots, even when the app draws nothing in them: a chat reply offers its run buttons for shell commands only, and each other block carried eight empty layers on macOS.

The names match the block's language in any case. A block without a language is left out as soon as the list names any. Empty, the default, keeps the slots in every block.

Test: `tests/chat/code-block-slots.test.tsx`.
