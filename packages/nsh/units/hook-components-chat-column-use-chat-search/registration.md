# components/chat/column/useChatSearch.ts

NSH port: `src/ported/components/chat/column/useChatSearch.ts`. Same export and return fields, plus `chatRootHandlers`.

## Replaced

| React | NSH |
|---|---|
| `chatRootRef: RefObject<HTMLDivElement>` | `RefObject<ViewRef>`; the chat root view sets it with `ref`. A missing root takes no shortcut, as React returns |
| `document` `keydown` with `eventMatchesShortcut(event, combo)` | `keymap.bind(keystroke, …, { when: "always" })`, the keystroke built from the same `getEffectiveShortcutCombo('find_in_file', overrides)` through packages/ui's `parseShortcut` and `keyToShortcutToken`. A combo React never matches (unassigned, empty, several chords, Super on macOS and iOS) binds nothing; a keystroke the keymap refuses binds nothing |
| `document.activeElement` inside the chat root | `chatRootHandlers.onFocusIn` / `onFocusOut` on the root view (`focus-within`) |
| nothing focused (`activeElement` null or body) | no focus inside the chat and no focused text field (`focusedField()` from `src/host/focus.ts`, read as a signal so the hook renders again) |
| capturing `pointerdown` on the document, inside or outside the root | `chatRootHandlers.onTouchStartCapture` sets it; leaving the chat with the focus clears it |
| `event.preventDefault()` when it opens search, the key goes on otherwise | the binding exists only while the chat would take the key, so a key it would not take is not consumed |

The session-change reset, the `focusRequest` counter, the VS Code and `messageSearchEnabled` guards and `closeChatSearch` are React's code unchanged.

## Not ported

- A press outside the chat that moves no keyboard focus (blank sidebar space) is not seen: React then stops taking the shortcut, NSH keeps the last press inside until the focus leaves the chat.
- A view outside the chat that holds the focus and is no text field (a button) reads as nothing focused, since NSH reports only text fields; React would not take the shortcut then, NSH falls back to the last press.
- On macOS in a browser React's `mod` also matches Control; NSH's `mod` is Command, as React's desktop shell matches it.

## Tests

packages/ui has no test for this module.

## Importers

- `components/chat/ChatContainer.tsx`: the chat root view takes `chatRootRef` and spreads `chatRootHandlers`.
