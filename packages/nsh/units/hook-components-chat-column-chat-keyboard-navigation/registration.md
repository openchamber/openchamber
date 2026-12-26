# components/chat/column/chatKeyboardNavigation.ts

NSH port: `src/ported/components/chat/column/chatKeyboardNavigation.ts`. Same exports: `shouldIgnoreChatNavigationTarget`, `useChatKeyboardNavigation`.

## Replaced

| React | NSH |
|---|---|
| `document.addEventListener('keydown')` with `ArrowUp` / `ArrowDown` and Alt alone | `keymap.bind({ "alt+up", "alt+down" }, { when: "notEditing", repeat: true })` in the same effect; a plain arrow is another keystroke and keeps scrolling |
| `event.defaultPrevented`, `event.isComposing` | a text input keeps its keys (`when: "notEditing"`), a focused control keeps its own bindings (keymap's default) |
| `hasBlockingChatOverlay()` read at key time | the same flags, read through a `useUIStore` selector so the binding is removed while an overlay blocks, and read again at key time |
| `document.activeElement` inside `scrollRef.current`, not on body | the parameter `transcriptFocused`: the owner passes the transcript list's own focus (`onFocusChange` of `Transcript`). While it is `false` nothing is bound, as React ignores a key when nothing is focused |
| `shouldIgnoreChatNavigationTarget(target)`: DOM `closest` over links, buttons, inputs, menus, dialogs, poppers | always `false`: NSH has no event targets, and React answers `false` for any target that is no HTMLElement. What the selector protected is held by the keymap rules above |
| `scrollRef: RefObject<HTMLDivElement>` | left out: a focused list is there |
| `event.preventDefault()` when it navigates | a binding consumes its key. React lets an ignored key reach the page; here the binding exists only while React would act, so an ignored key is not consumed |

## Not ported

- The `typeof window` guard: NSH always has the keymap.
- Focus on a non-interactive element inside the transcript other than the list itself (a row React makes focusable) counts as focused in React. NSH reports no focus for such views, so only the list's own focus arms the binding.

## Tests

packages/ui has no test for this module.

## Importers

- `components/chat/column/useColumnTurnNavigation.ts` in React. Its NSH port was removed unused: it had no importer, and React's version now reaches the sync layer through `usePromptRail`. In NSH `src/app/chat/ChatColumn.tsx` calls it with `src/app/chat/prompt-navigation.tsx`, which steps the prompts.
- `components/chat/column/ChatViewport.tsx` (`shouldIgnoreChatNavigationTarget`)
