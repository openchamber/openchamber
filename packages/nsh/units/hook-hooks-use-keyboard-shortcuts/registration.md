# useKeyboardShortcuts for NSH

`packages/ui/src/hooks/useKeyboardShortcuts.ts` is not ported as a hook. It is the web app's global keyboard dispatcher: one `window` `keydown`/`keyup` listener (plus `focusin`, `paste`, `pointerdown`, `blur` for prefix chords and the composer input redirect) that reads `KeyboardEvent` targets to decide focus ownership (`keyboard-shortcut-dom`: editable targets, open dropdowns, the terminal, Vim editors, IME composition), matches events against the user's bindings (`lib/shortcuts`: `eventMatchesShortcut`, prefix chords, `ShortcutDispatcher`, `shortcutRegistry`) and runs app actions across about twenty stores and modules. None of `lib/shortcuts`, `lib/sessionTabs`, `lib/editorFocus`, `lib/terminalFocus` or `hooks/keyboard-shortcut-dom` is admitted, and the event-target half has no NSH counterpart: NSH keys reach the app through `keymap.bind` (with `when`, `forFocus`, `overFocused`) and the application menu, not through one window listener.

## Where it goes in NSH

The NSH counterpart is an app-level keymap module, not a hook port:

| React part | NSH |
|---|---|
| bindings and their user overrides (`lib/shortcuts`, `useUIStore.shortcutOverrides`) | admit `lib/shortcuts` (pure: combos, normalization, registry) and turn each effective combo into `nsh/keymap` names |
| the window listener and `ShortcutDispatcher` | one `keymap.bind` per action with `when: "always"` or `forFocus`, rebound when the overrides change |
| focus ownership (editable targets, dropdowns, terminal, Vim, IME) | `keymap` scoping: a focused input keeps its editing keys, `forFocus` binds only while a view has the focus, overlays take Escape first |
| prefix chords (`eventMatchesShortcutPrefix`, digit follow-ups) | a two-step `keymap` binding: the prefix binds the follow-ups until a key or a timeout |
| the composer input redirect (typing anywhere goes to the composer) | the composer's own focus handling |
| actions (session tabs, history navigation, context panel and terminal toggles, zoom, theme, agents and models cycling, settings, mini-chat window, add selection to chat) | each action calls the same packages/ui store action (admitted stores) or its NSH unit |
| desktop IPC (`invokeDesktop`, mini-chat window) | the desktop shell's window API |

Each row is its own piece of work once `lib/shortcuts` is admitted; porting the 600-line listener as is would run a DOM event model NSH does not have.

## Lifted props

None; nothing is ported.

## Tests

`packages/ui/src/hooks/useKeyboardShortcuts.test.tsx` (8 cases) dispatches DOM `KeyboardEvent`s on happy-dom targets. They map to keymap tests of the module above: each binding runs its action once, an editable target keeps its keys, a prefix chord waits for its follow-up.

## Importers

- `app-effects` (`apps/AppEffects.tsx`); in NSH the app root installs the keymap module instead.
